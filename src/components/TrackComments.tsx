/**
 * TrackComments — 공개 트랙 YouTube 형 댓글 섹션 (Step 2 · HQ PR #52)
 *
 *  · 공개 트랙(visibility != 'private') 에서만 그린다 — 비공개 · 샘플 트랙은 MemoTab 이 안내 카드를 그린다.
 *  · 헤더: `댓글 · N개`
 *  · 로그인: 아바타 + 1줄→자동 확장 textarea(1~1,000자) — 입력/포커스 시 `취소` · `등록` 노출
 *  · 비로그인: 안내 + `로그인하고 댓글 남기기` → AuthModal
 *  · 목록: 최신순 20건씩(더 보기) · 아바타 · 작성자 · 시간(`방금 전` · `N분 전` · `YYYY.MM.DD` + `수정됨`)
 *    본인 댓글 `수정`/`삭제`(두 번 눌러 확인) · 원곡 작성자는 타인 댓글 `삭제`
 *  · 라이트/다크 · --app-font 상속 · 390px 가로 넘침 0
 */

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { AuthUser, Track, TrackComment } from '../types/dmp';
import type { Translate } from '../hooks/useI18n';
import {
  COMMENT_BODY_MAX,
  commentErrorCode,
  useTrackComments,
  type TrackCommentErrorCode,
} from '../hooks/useTrackComments';

interface TrackCommentsProps {
  t: Translate;
  track: Track;
  user: AuthUser | null;
  onOpenAuth: () => void;
  onToast: (text: string, tone?: 'info' | 'success' | 'warn' | 'error') => void;
  /** 신규 댓글 수 변화를 부모(배지 등)에 알리고 싶을 때 */
  onCountChange?: (n: number) => void;
}

const MAX_HEIGHT = 148;
const DELETE_ARM_MS = 3000;

function hueOf(seed: string): number {
  let h = 0;
  const s = String(seed || '');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
}

function initialOf(name: string): string {
  const chars = Array.from(String(name || '').trim());
  const first = chars.find((ch) => ch.trim() !== '') || '?';
  return first.toUpperCase();
}

function pad2(n: number): string {
  return n < 10 ? '0' + n : '' + n;
}

function formatCommentTime(ms: number | null, t: Translate): string {
  if (ms === null) return t('commentsJustNow');
  const diff = Date.now() - ms;
  if (diff < 60_000) return t('commentsJustNow');
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return t('commentsMinutesAgo', { n: minutes });
  const d = new Date(ms);
  return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate());
}

function isEdited(comment: TrackComment): boolean {
  if (comment.updatedAt === null) return comment.createdAt !== null;
  if (comment.createdAt === null) return false;
  return comment.updatedAt - comment.createdAt > 1000;
}

function autoGrow(el: HTMLTextAreaElement | null): void {
  if (!el) return;
  el.style.height = 'auto';
  const next = Math.min(el.scrollHeight || 0, MAX_HEIGHT);
  el.style.height = Math.max(next, 40) + 'px';
}

function errorMessage(code: TrackCommentErrorCode, t: Translate): string {
  if (code === 'auth-required') return t('commentsAuthRequired');
  if (code === 'empty') return t('commentsEmptyWarn');
  if (code === 'too-long') return t('commentsTooLong');
  if (code === 'permission-denied') return t('commentsPermissionDenied');
  if (code === 'offline') return t('commentsOfflineError');
  if (code === 'timeout') return t('commentsTimeoutError');
  return t('commentsSaveError');
}

function Avatar({ name, seed }: { name: string; seed: string }) {
  const style = { ['--av-h' as string]: String(hueOf(seed || name)) } as CSSProperties;
  return (
    <span className="cm-avatar" aria-hidden="true" style={style} data-testid="comment-avatar">
      {initialOf(name)}
    </span>
  );
}

export function TrackComments({ t, track, user, onOpenAuth, onToast, onCountChange }: TrackCommentsProps) {
  const trackId = track.docId ?? null;
  const isPublic = track.visibility !== 'private';
  const {
    comments,
    count,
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
  } = useTrackComments(trackId, isPublic, user);

  const [draft, setDraft] = useState('');
  const [focused, setFocused] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [armedId, setArmedId] = useState<string | null>(null);
  const [localError, setLocalError] = useState('');
  const [, setTick] = useState(0);

  const composeRef = useRef<HTMLTextAreaElement | null>(null);
  const editRef = useRef<HTMLTextAreaElement | null>(null);

  const uid = user?.uid ?? null;
  const trackAuthorUid = track.authorUid ?? '';
  const trimmed = draft.trim();
  const tooLong = trimmed.length > COMMENT_BODY_MAX;
  const canSubmit = trimmed.length >= 1 && !tooLong && !busy;
  const showActions = focused || draft.length > 0;

  useEffect(() => {
    const timer = window.setInterval(() => setTick((v) => v + 1), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    onCountChange?.(count);
  }, [count, onCountChange]);

  /* 트랙을 바꾸면 입력 · 편집 · 삭제 확인 상태 초기화 */
  useEffect(() => {
    setDraft('');
    setFocused(false);
    setEditingId(null);
    setEditDraft('');
    setArmedId(null);
    setLocalError('');
  }, [trackId]);

  /* 삭제 확인(두 번 눌러 확인) 3초 뒤 해제 */
  useEffect(() => {
    if (!armedId) return undefined;
    const timer = window.setTimeout(() => setArmedId(null), DELETE_ARM_MS);
    return () => window.clearTimeout(timer);
  }, [armedId]);

  /* 편집 입력칸이 열리면 자동 높이 + 포커스 */
  useEffect(() => {
    if (!editingId) return;
    const el = editRef.current;
    if (!el) return;
    autoGrow(el);
    try {
      el.focus();
      const end = el.value.length;
      el.setSelectionRange(end, end);
    } catch {
      /* ignore */
    }
  }, [editingId]);

  const countLabel = useMemo(() => t('commentsCount', { n: count }), [count, t]);

  const toastError = useCallback(
    (err: unknown) => {
      const code = commentErrorCode(err);
      const msg = errorMessage(code, t);
      setLocalError(msg);
      onToast(msg, 'error');
    },
    [onToast, t]
  );

  const onSubmit = useCallback(() => {
    if (busy || !trimmed) return;
    if (tooLong) {
      setLocalError(t('commentsTooLong'));
      onToast(t('commentsTooLong'), 'error');
      return;
    }
    setLocalError('');
    addComment(draft)
      .then(() => {
        setDraft('');
        setFocused(false);
        if (composeRef.current) composeRef.current.style.height = 'auto';
      })
      .catch((err: unknown) => toastError(err));
  }, [addComment, busy, draft, onToast, t, toastError, tooLong, trimmed]);

  const onCancelCompose = useCallback(() => {
    setDraft('');
    setFocused(false);
    setLocalError('');
    if (composeRef.current) composeRef.current.style.height = 'auto';
  }, []);

  const startEdit = useCallback((comment: TrackComment) => {
    setArmedId(null);
    setEditingId(comment.id);
    setEditDraft(comment.body);
  }, []);

  const cancelEdit = useCallback(() => {
    setEditingId(null);
    setEditDraft('');
  }, []);

  const saveEdit = useCallback(
    (comment: TrackComment) => {
      if (busy || !editDraft.trim()) return;
      if (editDraft.trim().length > COMMENT_BODY_MAX) {
        onToast(t('commentsTooLong'), 'error');
        return;
      }
      updateComment(comment.id, editDraft)
        .then(() => {
          setEditingId(null);
          setEditDraft('');
        })
        .catch((err: unknown) => toastError(err));
    },
    [busy, editDraft, onToast, t, toastError, updateComment]
  );

  const onDelete = useCallback(
    (comment: TrackComment) => {
      if (busy) return;
      if (armedId !== comment.id) {
        setArmedId(comment.id);
        return;
      }
      setArmedId(null);
      deleteComment(comment.id)
        .then(() => onToast(t('commentsDeletedToast'), 'success'))
        .catch((err: unknown) => {
          const code = commentErrorCode(err);
          const msg =
            code === 'permission-denied'
              ? t('commentsDeletePermission')
              : code === 'offline'
                ? t('commentsOfflineError')
                : code === 'timeout'
                  ? t('commentsTimeoutError')
                  : t('commentsDeleteError');
          onToast(msg, 'error');
        });
    },
    [armedId, busy, deleteComment, onToast, t]
  );

  const loadErrorMessage =
    error === 'permission-denied'
      ? t('commentsPermissionError')
      : error === 'offline'
        ? t('commentsOfflineError')
        : error === 'timeout'
          ? t('commentsTimeoutError')
          : t('commentsSaveError');

  return (
    <section className="comments" aria-label={t('commentTitle')} data-testid="track-comments">
      <div className="comments-head">
        <span className="comments-title">{t('commentTitle')}</span>
        <span className="comments-count" data-testid="comments-count" data-fs-lock>
          {countLabel}
        </span>
      </div>

      {!user ? (
        <div className="comments-login" data-testid="comments-login-prompt">
          <p className="comments-login-text">{t('commentsLoginPrompt')}</p>
          <button type="button" className="comments-login-btn" data-testid="comments-login-btn" onClick={onOpenAuth}>
            {t('commentsLoginBtn')}
          </button>
        </div>
      ) : (
        <div className="comment-compose">
          <Avatar name={authorName} seed={uid ?? authorName} />
          <div className="comment-compose-main">
            <textarea
              ref={composeRef}
              className="comment-input"
              data-testid="comment-input"
              value={draft}
              rows={1}
              placeholder={t('commentsPlaceholder')}
              aria-label={t('commentsPlaceholder')}
              onChange={(e) => {
                setDraft(e.target.value);
                setLocalError('');
                autoGrow(e.target);
              }}
              onFocus={() => setFocused(true)}
            />
            {(showActions || localError) && (
              <div className="comment-compose-foot">
                <span className={`comment-count${tooLong ? ' is-limit' : ''}`} data-fs-lock>
                  {draft.length}/{COMMENT_BODY_MAX}
                </span>
                <div className="comment-compose-btns">
                  <button type="button" className="comment-btn ghost" data-testid="comment-cancel" onClick={onCancelCompose}>
                    {t('commentsCancel')}
                  </button>
                  <button type="button" className="comment-btn primary" data-testid="comment-submit" disabled={!canSubmit} onClick={onSubmit}>
                    {busy ? t('commentsSubmitWorking') : t('commentsSubmit')}
                  </button>
                </div>
              </div>
            )}
            {localError && (
              <p className="comment-error" role="alert" data-testid="comment-error">
                {localError}
              </p>
            )}
          </div>
        </div>
      )}

      {loading && (
        <p className="comments-state" data-testid="comments-loading">
          {t('commentsLoading')}
        </p>
      )}
      {!loading && error && (
        <p className="comments-state is-error" role="alert" data-testid="comments-error">
          {loadErrorMessage}
        </p>
      )}
      {!loading && !error && comments.length === 0 && (
        <p className="comments-state" data-testid="comments-empty">
          {t('commentsEmpty')}
        </p>
      )}

      {comments.length > 0 && (
        <ul className="comment-list" data-testid="comment-list">
          {comments.map((c) => {
            const mine = !!uid && c.authorUid === uid;
            const canDelete = !!uid && (mine || (!!trackAuthorUid && uid === trackAuthorUid));
            const editing = editingId === c.id;
            const armed = armedId === c.id;
            const updated = isEdited(c);
            return (
              <li key={c.id} className="comment-item" data-testid="comment-item" data-comment-id={c.id} data-own={mine ? 'true' : 'false'}>
                <Avatar name={c.author} seed={c.authorUid || c.author} />
                <div className="comment-main">
                  <div className="comment-meta">
                    <span className="comment-author" data-testid="comment-author">
                      {c.author}
                    </span>
                    {!!trackAuthorUid && c.authorUid === trackAuthorUid && (
                      <span className="comment-owner-badge" data-testid="comment-owner-badge">
                        {t('commentsOwnerBadge')}
                      </span>
                    )}
                    <span className="comment-time" data-fs-lock>
                      {formatCommentTime(c.createdAt, t)}
                      {updated ? ` · ${t('commentsEdited')}` : ''}
                    </span>
                  </div>

                  {editing ? (
                    <div className="comment-edit">
                      <textarea
                        ref={editRef}
                        className="comment-input"
                        data-testid="comment-edit-input"
                        value={editDraft}
                        rows={1}
                        aria-label={t('commentsEditAria')}
                        onChange={(e) => {
                          setEditDraft(e.target.value);
                          autoGrow(e.target);
                        }}
                      />
                      <div className="comment-compose-foot">
                        <span className={`comment-count${editDraft.trim().length > COMMENT_BODY_MAX ? ' is-limit' : ''}`} data-fs-lock>
                          {editDraft.length}/{COMMENT_BODY_MAX}
                        </span>
                        <div className="comment-compose-btns">
                          <button type="button" className="comment-btn ghost" data-testid="comment-edit-cancel" onClick={cancelEdit}>
                            {t('commentsCancel')}
                          </button>
                          <button
                            type="button"
                            className="comment-btn primary"
                            data-testid="comment-edit-save"
                            disabled={busy || !editDraft.trim() || editDraft.trim().length > COMMENT_BODY_MAX}
                            onClick={() => saveEdit(c)}
                          >
                            {t('commentsEditSave')}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="comment-body" data-testid="comment-body">
                      {c.body}
                    </p>
                  )}

                  {!editing && (
                    <div className="comment-actions">
                      {mine && (
                        <button type="button" className="comment-link" data-testid="comment-edit-btn" onClick={() => startEdit(c)}>
                          {t('commentsEdit')}
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          className={`comment-link danger${armed ? ' is-armed' : ''}`}
                          data-testid="comment-delete-btn"
                          onClick={() => onDelete(c)}
                        >
                          {armed ? t('commentsDeleteConfirm') : t('commentsDelete')}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {hasMore && (
        <button type="button" className="comments-more" data-testid="comments-more" disabled={loadingMore} onClick={() => void loadMore()}>
          {loadingMore ? t('commentsLoadingMore') : t('commentsMore')}
        </button>
      )}
    </section>
  );
}

export default TrackComments;
