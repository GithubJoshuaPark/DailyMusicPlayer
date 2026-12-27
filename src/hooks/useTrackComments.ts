/**
 * useTrackComments — 공개 트랙 YouTube 형 댓글 훅 (Step 2 · HQ PR #52)
 *
 * Firestore 경로 `tracks/{trackId}/comments/{commentId}` — 보안 규칙을 정확히 따른다.
 *  · 문서 필드는 정확히 5개만: authorUid · author(1~30자) · body(1~1,000자) · createdAt · updatedAt
 *      - `id` · `trackId` 같은 여분 필드를 넣지 않는다(규칙 `keys().hasOnly([...])`).
 *      - createdAt · updatedAt 은 반드시 serverTimestamp() (Timestamp 타입).
 *  · 작성: 공개 트랙(visibility != 'private') + 로그인 사용자, authorUid == 로그인 uid
 *  · 수정: 댓글 작성자 본인만 — body · author · updatedAt(serverTimestamp) 만 갱신 (authorUid · createdAt 불변)
 *  · 삭제: 댓글 작성자 또는 원곡(트랙) 작성자
 *  · 구독: `query(col, orderBy('createdAt','desc'), limit(20))` 최신 20건 실시간 창
 *  · 페이지네이션: `loadMore()` 가 최신 창의 마지막 문서 커서로 `startAfter(cursor)` + `limit(20)`
 *    → 과거 댓글(olderComments)에 이어 붙이고 ID 중복 제거 후 최신순 정렬. 응답 < 20 이면 hasMore=false.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot, Unsubscribe } from 'firebase/firestore';
import { getFirebase } from '../lib/firebase';
import type { AuthUser, TrackComment } from '../types/dmp';

export const COMMENTS_SUBCOLLECTION = 'comments';
export const COMMENTS_PAGE_SIZE = 20;
export const COMMENT_AUTHOR_MAX = 30;
export const COMMENT_BODY_MAX = 1000;
const COMMENTS_TIMEOUT_MS = 12000;

export type TrackCommentErrorCode =
  | 'auth-required'
  | 'empty'
  | 'too-long'
  | 'permission-denied'
  | 'offline'
  | 'timeout'
  | 'error';

export class TrackCommentError extends Error {
  code: TrackCommentErrorCode;
  constructor(code: TrackCommentErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'TrackCommentError';
    this.code = code;
  }
}

export interface UseTrackCommentsResult {
  comments: TrackComment[];
  count: number;
  loading: boolean;
  /** 구독 오류 코드 (없으면 null) */
  error: TrackCommentErrorCode | null;
  /** 쓰기 요청 진행 중 */
  busy: boolean;
  /** 로그인 사용자의 댓글 작성자 이름 (displayName → 이메일 앞부분 → fallback, 30자) */
  authorName: string;
  hasMore: boolean;
  loadingMore: boolean;
  loadMore: () => Promise<void>;
  addComment: (body: string) => Promise<void>;
  updateComment: (commentId: string, body: string) => Promise<void>;
  deleteComment: (commentId: string) => Promise<void>;
}

/* ── 헬퍼 ─────────────────────────────────────────────── */

/** Timestamp | millis | null → epoch millis (serverTimestamp 반영 전이면 null) */
export function commentMillis(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const v = value as { toMillis?: () => number; seconds?: number };
  if (typeof v.toMillis === 'function') {
    try {
      return v.toMillis();
    } catch {
      return null;
    }
  }
  if (typeof v.seconds === 'number') return v.seconds * 1000;
  return null;
}

/** 로그인 사용자 → 댓글 작성자 이름 (displayName → email 앞부분 → fallback) · 1~30자 */
export function commentAuthorName(user: AuthUser | null, fallback = 'user'): string {
  if (!user) return '';
  const displayName = String(user.displayName || '').trim();
  if (displayName) return displayName.slice(0, COMMENT_AUTHOR_MAX);
  const email = String(user.email || '').trim();
  const local = (email.indexOf('@') >= 0 ? email.slice(0, email.indexOf('@')) : email).trim();
  const name = local || String(fallback || '').trim() || '-';
  return name.slice(0, COMMENT_AUTHOR_MAX);
}

function normalizeBody(raw: string): string {
  const body = String(raw ?? '').trim();
  if (body.length < 1) throw new TrackCommentError('empty');
  if (body.length > COMMENT_BODY_MAX) throw new TrackCommentError('too-long');
  return body;
}

export function commentErrorCode(err: unknown): TrackCommentErrorCode {
  if (err && typeof err === 'object' && (err as { name?: string }).name === 'TrackCommentError') {
    const code = (err as { code?: string }).code;
    if (code) return code as TrackCommentErrorCode;
  }
  const e = err as { code?: string; name?: string } | null;
  const code = String((e && e.code) || '').toLowerCase();
  if (code.includes('permission-denied')) return 'permission-denied';
  if (code.includes('unauthenticated') || code === 'auth-required') return 'auth-required';
  if (code.includes('unavailable') || code.includes('offline')) return 'offline';
  if (code === 'timeout' || (e && e.name === 'TimeoutError')) return 'timeout';
  return 'error';
}

function normalizeComment(id: string, data: DocumentData): TrackComment {
  return {
    id: String(id),
    authorUid: String(data.authorUid || ''),
    author: String(data.author || ''),
    body: String(data.body || ''),
    createdAt: commentMillis(data.createdAt),
    updatedAt: commentMillis(data.updatedAt),
  };
}

function compareComments(a: TrackComment, b: TrackComment): number {
  const at = a.createdAt;
  const bt = b.createdAt;
  if (at === null && bt === null) return a.id < b.id ? 1 : -1;
  if (at === null) return -1;
  if (bt === null) return 1;
  if (bt !== at) return bt - at;
  return a.id < b.id ? 1 : -1;
}

function sortComments(list: TrackComment[]): TrackComment[] {
  return [...list].sort(compareComments);
}

function dedupeById(list: TrackComment[]): TrackComment[] {
  const map = new Map<string, TrackComment>();
  for (const c of list) map.set(c.id, c);
  return Array.from(map.values());
}

function mergeComments(live: TrackComment[], older: TrackComment[]): TrackComment[] {
  return sortComments(dedupeById([...older, ...live]));
}

function withTimeout<T>(promise: Promise<T> | T, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let done = false;
    const timer = window.setTimeout(() => {
      if (done) return;
      done = true;
      const e = new Error('comment timeout') as Error & { code?: string };
      e.name = 'TimeoutError';
      e.code = 'timeout';
      reject(e);
    }, ms);
    Promise.resolve(promise).then(
      (v) => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        reject(e);
      }
    );
  });
}

/* ── 훅 ───────────────────────────────────────────────── */

export function useTrackComments(trackId: string | null | undefined, enabled: boolean, user: AuthUser | null): UseTrackCommentsResult {
  const [liveComments, setLiveComments] = useState<TrackComment[]>([]);
  const [olderComments, setOlderComments] = useState<TrackComment[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<TrackCommentErrorCode | null>(null);
  const [busy, setBusy] = useState(false);

  const id = String(trackId || '');
  const active = !!id && enabled;

  const liveRef = useRef<TrackComment[]>([]);
  const olderRef = useRef<TrackComment[]>([]);
  const lastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const hasMoreRef = useRef(false);
  const loadingMoreRef = useRef(false);
  const exhaustedRef = useRef(false);
  const genRef = useRef(0);

  const comments = useMemo(() => mergeComments(liveComments, olderComments), [liveComments, olderComments]);

  useEffect(() => {
    const gen = ++genRef.current;
    liveRef.current = [];
    olderRef.current = [];
    lastDocRef.current = null;
    hasMoreRef.current = false;
    loadingMoreRef.current = false;
    exhaustedRef.current = false;
    setLiveComments([]);
    setOlderComments([]);
    setHasMore(false);
    setLoadingMore(false);

    if (!active) {
      setLoading(false);
      setError(null);
      return undefined;
    }
    let alive = true;
    let unsubscribe: Unsubscribe | null = null;
    setLoading(true);
    setError(null);

    const applyOlder = (list: TrackComment[]): void => {
      olderRef.current = list;
      setOlderComments(list);
    };

    getFirebase()
      .then((fb) => {
        if (!alive || gen !== genRef.current) return;
        const F = fb.fsMod;
        const col = F.collection(fb.db, 'tracks', id, COMMENTS_SUBCOLLECTION);
        const q = F.query(col, F.orderBy('createdAt', 'desc'), F.limit(COMMENTS_PAGE_SIZE));
        unsubscribe = F.onSnapshot(
          q,
          (snap) => {
            if (!alive || gen !== genRef.current) return;
            const list: TrackComment[] = [];
            snap.forEach((docSnap) => {
              list.push(normalizeComment(docSnap.id, docSnap.data()));
            });
            const sorted = sortComments(list);
            const prev = liveRef.current;
            const nextIds = new Set(sorted.map((c) => c.id));
            const prevIds = new Set(prev.map((c) => c.id));
            const removed = prev.filter((c) => !nextIds.has(c.id));
            if (removed.length) {
              const topPrev = prev[0];
              const added = sorted.filter((c) => !prevIds.has(c.id));
              const newArrived = added.some((c) => !topPrev || compareComments(c, topPrev) < 0);
              if (newArrived) {
                applyOlder(dedupeById([...olderRef.current, ...removed]));
              } else {
                const removedIds = new Set(removed.map((c) => c.id));
                const nextOlder = olderRef.current.filter((c) => !removedIds.has(c.id));
                if (nextOlder.length !== olderRef.current.length) applyOlder(nextOlder);
              }
            }
            liveRef.current = sorted;
            setLiveComments(sorted);
            const docs = snap.docs;
            lastDocRef.current = docs.length ? docs[docs.length - 1] : null;
            const more = sorted.length >= COMMENTS_PAGE_SIZE && !!lastDocRef.current && !exhaustedRef.current;
            hasMoreRef.current = more;
            setHasMore(more);
            setLoading(false);
            setError(null);
          },
          (err) => {
            if (!alive || gen !== genRef.current) return;
            setLoading(false);
            setError(commentErrorCode(err));
          }
        );
      })
      .catch((err) => {
        if (!alive || gen !== genRef.current) return;
        setLoading(false);
        setError(commentErrorCode(err));
      });

    return () => {
      alive = false;
      if (unsubscribe) {
        try {
          unsubscribe();
        } catch {
          /* ignore */
        }
      }
    };
  }, [active, id]);

  const loadMore = useCallback(async (): Promise<void> => {
    if (!active) return;
    if (loadingMoreRef.current || !hasMoreRef.current) return;
    const cursor = lastDocRef.current;
    if (!cursor) return;
    const gen = genRef.current;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const fb = await getFirebase();
      if (gen !== genRef.current) return;
      const F = fb.fsMod;
      const col = F.collection(fb.db, 'tracks', id, COMMENTS_SUBCOLLECTION);
      const q = F.query(col, F.orderBy('createdAt', 'desc'), F.startAfter(cursor), F.limit(COMMENTS_PAGE_SIZE));
      const snap = await F.getDocs(q);
      if (gen !== genRef.current) return;
      const list: TrackComment[] = [];
      snap.forEach((docSnap) => {
        list.push(normalizeComment(docSnap.id, docSnap.data()));
      });
      const docs = snap.docs;
      if (docs.length) lastDocRef.current = docs[docs.length - 1];
      olderRef.current = dedupeById([...olderRef.current, ...list]);
      setOlderComments(olderRef.current);
      if (list.length < COMMENTS_PAGE_SIZE) exhaustedRef.current = true;
      const more = list.length >= COMMENTS_PAGE_SIZE && !exhaustedRef.current;
      hasMoreRef.current = more;
      setHasMore(more);
    } catch {
      /* 실패하면 hasMore 를 유지해 버튼으로 다시 시도할 수 있게 둔다 */
    } finally {
      if (gen === genRef.current) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [active, id]);

  const authorName = commentAuthorName(user);

  const requireUser = useCallback((): AuthUser => {
    if (!user || !user.uid) throw new TrackCommentError('auth-required');
    return user;
  }, [user]);

  const runWrite = useCallback(async (job: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    try {
      await withTimeout(job(), COMMENTS_TIMEOUT_MS);
    } catch (err) {
      throw new TrackCommentError(commentErrorCode(err), String((err as Error)?.message || err));
    } finally {
      setBusy(false);
    }
  }, []);

  const addComment = useCallback(
    async (rawBody: string): Promise<void> => {
      const u = requireUser();
      if (!active) throw new TrackCommentError('error');
      const body = normalizeBody(rawBody);
      const author = commentAuthorName(u);
      await runWrite(async () => {
        const fb = await getFirebase();
        const F = fb.fsMod;
        const col = F.collection(fb.db, 'tracks', id, COMMENTS_SUBCOLLECTION);
        /* 정확히 5개 필드만 — id/trackId 등 여분 필드 금지 · 시간은 serverTimestamp() */
        await F.addDoc(col, {
          authorUid: u.uid,
          author,
          body,
          createdAt: F.serverTimestamp(),
          updatedAt: F.serverTimestamp(),
        });
      });
    },
    [active, id, requireUser, runWrite]
  );

  const updateComment = useCallback(
    async (commentId: string, rawBody: string): Promise<void> => {
      const u = requireUser();
      if (!active) throw new TrackCommentError('error');
      const body = normalizeBody(rawBody);
      const author = commentAuthorName(u);
      const cid = String(commentId || '');
      if (!cid) throw new TrackCommentError('error');
      await runWrite(async () => {
        const fb = await getFirebase();
        const F = fb.fsMod;
        /* body · author · updatedAt 만 갱신 (authorUid · createdAt 불변 — 보안 규칙) */
        await F.updateDoc(F.doc(fb.db, 'tracks', id, COMMENTS_SUBCOLLECTION, cid), {
          author,
          body,
          updatedAt: F.serverTimestamp(),
        });
      });
    },
    [active, id, requireUser, runWrite]
  );

  const deleteComment = useCallback(
    async (commentId: string): Promise<void> => {
      requireUser();
      if (!active) throw new TrackCommentError('error');
      const cid = String(commentId || '');
      if (!cid) throw new TrackCommentError('error');
      await runWrite(async () => {
        const fb = await getFirebase();
        const F = fb.fsMod;
        await F.deleteDoc(F.doc(fb.db, 'tracks', id, COMMENTS_SUBCOLLECTION, cid));
      });
    },
    [active, id, requireUser, runWrite]
  );

  return {
    comments,
    count: comments.length,
    loading,
    error,
    busy,
    authorName,
    hasMore,
    loadingMore,
    loadMore,
    addComment,
    updateComment,
    deleteComment,
  };
}

export default useTrackComments;
