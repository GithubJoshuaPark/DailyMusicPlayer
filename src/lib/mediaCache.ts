/**
 * mediaCache — 《Daily Music Player》 PR #7 · PR #9 미디어 IndexedDB 캐시 (`dmp_media_cache_v1`)
 *
 *  · 목적: 오디오 · 자켓 · 가사(lrc)를 한 번 받아 두고, 트랙 전환·반복 재생 때 네트워크 없이
 *          메모리 Object URL(오디오/자켓) · 텍스트(가사)로 즉시 전환(iOS Safari 연속 재생의 `NotAllowedError` 완화와 짝).
 *  · DB    : `dmp_media_cache_v1` (version 1 — PR #9 도 DB 이름·버전 그대로, 기존 audio/jacket 캐시 보존)
 *            object store `media` (`keyPath: 'key'`, index `lastUsedAt`)
 *  · 키    : `${track.source}:${track.id}|${track.updatedAt ?? ''}|${kind}` (`kind: 'audio' | 'jacket' | 'lrc'`)
 *  · 값    : `{ key, trackId, kind, blob, size, contentType, lastUsedAt }`
 *            (`lrc` 는 `text/plain; charset=utf-8` Blob · URL 기반 가사 `track.lrcUrl` 만 저장 · 인라인 `lrcText` 는 저장 안 함)
 *  · 용량  : 최대 150 MB — 초과 시 `lastUsedAt` 오래된 순 LRU 삭제
 *  · 안전  : IndexedDB 불가 · 프라이빗 모드 · CORS · 네트워크 오류는 모두 조용히 원본 URL 폴백.
 *            `blob:` · `data:` URL 은 다시 fetch 하지 않고 그대로 반환(비공개 트랙 인증 Blob 보호).
 */

import type { Track } from '../types/dmp';

export const MEDIA_CACHE_DB = 'dmp_media_cache_v1';
export const MEDIA_CACHE_STORE = 'media';
export const MEDIA_CACHE_INDEX = 'lastUsedAt';
export const MAX_CACHE_BYTES = 150 * 1024 * 1024;

export type MediaCacheKind = 'audio' | 'jacket' | 'lrc';
/** lrc 가사 Blob 저장 contentType */
export const LRC_CONTENT_TYPE = 'text/plain; charset=utf-8';

export interface MediaCacheRecord {
  key: string;
  trackId: string;
  kind: MediaCacheKind;
  blob: Blob;
  size: number;
  contentType: string;
  lastUsedAt: number;
}

/** 캐시 키 — 트랙 출처 · id · revision · updatedAt(있으면) · 종류 (P0-② revision 포함) */
export function mediaCacheKey(track: Track, kind: MediaCacheKind): string {
  const updatedAt = (track as Track & { updatedAt?: number | string }).updatedAt ?? '';
  const revision = typeof track.revision === 'number' && Number.isFinite(track.revision) ? track.revision : 0;
  return `${track.source}:${track.id}|r${revision}|${updatedAt}|${kind}`;
}

function isInlineOrBlobUrl(url: string): boolean {
  return /^(blob:|data:)/i.test(url);
}

/* ------------------------------------------------------------------ *
 * 메모리 맵 — 같은 키에 Object URL 을 중복 생성하지 않고 재사용한다.
 * `peekCachedMediaUrl` 은 동기 lookup 이라 goTo / ended 핸들러에서 즉시 el.src 전환에 쓴다.
 * ------------------------------------------------------------------ */

const objectUrls = new Map<string, { url: string; trackId: string }>();
/** lrc 가사 텍스트 메모리 맵 — 같은 트랙 가사를 Object URL / IndexedDB 재조회 없이 즉시 재사용 */
const lrcTexts = new Map<string, { text: string; trackId: string }>();

export function peekCachedMediaUrl(key: string): string | null {
  return objectUrls.get(key)?.url ?? null;
}

/** lrc 가사 텍스트 동기 lookup(메모리 맵 전용) — 없으면 null */
export function peekCachedLrcText(key: string): string | null {
  return lrcTexts.get(key)?.text ?? null;
}

function rememberObjectUrl(key: string, trackId: string, url: string): string {
  const prev = objectUrls.get(key);
  if (prev && prev.url !== url) {
    try {
      URL.revokeObjectURL(prev.url);
    } catch {
      /* ignore */
    }
  }
  objectUrls.set(key, { url, trackId });
  return url;
}

function revokeObjectUrl(key: string): void {
  const prev = objectUrls.get(key);
  if (!prev) return;
  try {
    URL.revokeObjectURL(prev.url);
  } catch {
    /* ignore */
  }
  objectUrls.delete(key);
}

/* ------------------------------------------------------------------ *
 * IndexedDB helpers — 실패하면 모두 null / no-op (예외를 밖으로 내보내지 않는다)
 * ------------------------------------------------------------------ */

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      if (typeof indexedDB === 'undefined' || !indexedDB) {
        resolve(null);
        return;
      }
      const req = indexedDB.open(MEDIA_CACHE_DB, 1);
      req.onupgradeneeded = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(MEDIA_CACHE_STORE)) {
            const store = db.createObjectStore(MEDIA_CACHE_STORE, { keyPath: 'key' });
            store.createIndex(MEDIA_CACHE_INDEX, 'lastUsedAt', { unique: false });
          }
        } catch {
          /* ignore */
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        try {
          db.onversionchange = () => db.close();
        } catch {
          /* ignore */
        }
        resolve(db);
      };
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T | null> {
  return new Promise<T | null>((resolve) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

async function idbGet(db: IDBDatabase, key: string): Promise<MediaCacheRecord | null> {
  try {
    const tx = db.transaction(MEDIA_CACHE_STORE, 'readonly');
    const rec = await reqToPromise<MediaCacheRecord | undefined>(tx.objectStore(MEDIA_CACHE_STORE).get(key));
    return rec ?? null;
  } catch {
    return null;
  }
}

async function idbGetAll(db: IDBDatabase): Promise<MediaCacheRecord[]> {
  try {
    const tx = db.transaction(MEDIA_CACHE_STORE, 'readonly');
    const all = await reqToPromise<MediaCacheRecord[]>(tx.objectStore(MEDIA_CACHE_STORE).getAll());
    return Array.isArray(all) ? all : [];
  } catch {
    return [];
  }
}

function txDone(tx: IDBTransaction): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    try {
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function idbPut(db: IDBDatabase, record: MediaCacheRecord): Promise<boolean> {
  try {
    const tx = db.transaction(MEDIA_CACHE_STORE, 'readwrite');
    tx.objectStore(MEDIA_CACHE_STORE).put(record);
    return await txDone(tx);
  } catch {
    return false;
  }
}

/**
 * PR #26 — IndexedDB 저장(idbPut) + LRU 상한(enforceCap)을 **백그라운드(fire-and-forget)** 로 실행한다.
 *  · 호출부는 네트워크 fetch 성공 직후 메모리 캐시(`lrcTexts` / `objectUrls`)에 저장하고 즉시 반환한다.
 *  · 저장 실패 · IndexedDB 불가는 기존과 동일하게 조용히 삼켜 재생/가사 표시를 막지 않는다.
 */
function persistInBackground(record: MediaCacheRecord): void {
  void (async () => {
    try {
      const db = await openDb();
      if (!db) return;
      await idbPut(db, record);
      await enforceCap(db);
    } catch {
      /* IndexedDB 실패해도 이번 세션 메모리 캐시로 계속 재생/표시 */
    }
  })();
}

async function idbDeleteMany(db: IDBDatabase, keys: string[]): Promise<void> {
  if (!keys.length) return;
  try {
    const tx = db.transaction(MEDIA_CACHE_STORE, 'readwrite');
    const store = tx.objectStore(MEDIA_CACHE_STORE);
    for (const k of keys) store.delete(k);
    await txDone(tx);
  } catch {
    /* ignore */
  }
}

async function idbTouch(db: IDBDatabase, key: string): Promise<void> {
  try {
    const rec = await idbGet(db, key);
    if (!rec) return;
    rec.lastUsedAt = Date.now();
    await idbPut(db, rec);
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ *
 * LRU — 최대 150MB 초과 시 lastUsedAt 오래된 순으로 삭제
 * ------------------------------------------------------------------ */

function recordBytes(rec: MediaCacheRecord): number {
  const size = Number(rec.size);
  if (Number.isFinite(size) && size > 0) return size;
  return rec.blob && typeof rec.blob.size === 'number' ? rec.blob.size : 0;
}

async function enforceCap(db: IDBDatabase): Promise<void> {
  try {
    const all = await idbGetAll(db);
    let total = all.reduce((sum, r) => sum + recordBytes(r), 0);
    if (total <= MAX_CACHE_BYTES) return;
    const sorted = [...all].sort((a, b) => (Number(a.lastUsedAt) || 0) - (Number(b.lastUsedAt) || 0));
    const drop: string[] = [];
    for (const rec of sorted) {
      if (total <= MAX_CACHE_BYTES) break;
      drop.push(rec.key);
      total -= recordBytes(rec);
    }
    await idbDeleteMany(db, drop);
    for (const k of drop) {
      revokeObjectUrl(k);
      lrcTexts.delete(k);
    }
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ *
 * 공개 API
 * ------------------------------------------------------------------ */

/** 캐시된 Blob → Object URL (메모리 맵 재사용 · lastUsedAt 갱신). 없으면 null */
export async function getCachedMediaUrl(key: string): Promise<string | null> {
  const mem = objectUrls.get(key);
  if (mem) {
    void openDb().then((db) => (db ? idbTouch(db, key) : undefined));
    return mem.url;
  }
  const db = await openDb();
  if (!db) return null;
  const rec = await idbGet(db, key);
  if (!rec || !rec.blob) return null;
  try {
    const url = rememberObjectUrl(key, rec.trackId, URL.createObjectURL(rec.blob));
    void idbTouch(db, key);
    return url;
  } catch {
    return null;
  }
}

const inflight = new Map<string, Promise<string>>();

/**
 * 캐시에 있으면 즉시 Object URL, 없으면 fetch → Blob 저장 → Object URL.
 * `blob:` · `data:` URL 은 그대로 반환. 어떤 오류에서도 예외 없이 원본 `url` 폴백.
 */
export function fetchAndCacheMedia(key: string, trackId: string, kind: MediaCacheKind, url: string): Promise<string> {
  if (!url) return Promise.resolve('');
  if (isInlineOrBlobUrl(url)) return Promise.resolve(url);
  const running = inflight.get(key);
  if (running) return running;
  const job = (async (): Promise<string> => {
    try {
      const mem = objectUrls.get(key);
      if (mem) {
        void openDb().then((db) => (db ? idbTouch(db, key) : undefined));
        return mem.url;
      }
      const db = await openDb();
      if (db) {
        const rec = await idbGet(db, key);
        if (rec && rec.blob) {
          try {
            const url2 = rememberObjectUrl(key, rec.trackId, URL.createObjectURL(rec.blob));
            void idbTouch(db, key);
            return url2;
          } catch {
            /* fall through to fetch */
          }
        }
      }
      let res: Response;
      try {
        res = await fetch(url);
      } catch {
        return url;
      }
      if (!res || !res.ok) return url;
      let blob: Blob;
      try {
        blob = await res.blob();
      } catch {
        return url;
      }
      if (!blob || blob.size <= 0) return url;
      const contentType =
        blob.type ||
        res.headers.get('content-type') ||
        (kind === 'audio' ? 'audio/mpeg' : kind === 'jacket' ? 'image/*' : LRC_CONTENT_TYPE);
      let objUrl: string;
      try {
        objUrl = URL.createObjectURL(blob);
      } catch {
        return url;
      }
      rememberObjectUrl(key, trackId, objUrl);
      const record: MediaCacheRecord = {
        key,
        trackId,
        kind,
        blob,
        size: blob.size,
        contentType,
        lastUsedAt: Date.now(),
      };
      // PR #26 — idbPut + enforceCap 은 await 하지 않고 백그라운드로 실행 → Object URL 즉시 반환
      persistInBackground(record);
      return objUrl;
    } catch {
      return url;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, job);
  return job;
}

/* ------------------------------------------------------------------ *
 * lrc 가사 캐시 (PR #9) — `kind: 'lrc'` · `text/plain; charset=utf-8` Blob
 *  · URL 기반 가사(`track.lrcUrl`)만 저장한다. 인라인 `track.lrcText` 는 useLyrics 가 즉시 파싱해 표시(중복 저장 안 함).
 * ------------------------------------------------------------------ */

/** PR #24 — 가사 로드 결과(읽기 전용 모달이 `없음` 과 `실패` 를 구분해 재시도 안내를 띄우기 위함) */
export type LrcLoadResult =
  | { status: 'ok'; text: string }
  | { status: 'empty' }
  | { status: 'none' }
  | { status: 'error' };

const inflightLrc = new Map<string, Promise<LrcLoadResult>>();

/** URL 가사 원문 fetch — 실패(네트워크 · HTTP · 본문 읽기)는 `error`, 빈 본문은 `empty` (빈 가사는 절대 캐시하지 않는다) */
async function fetchLrcResult(url: string): Promise<LrcLoadResult> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    return { status: 'error' };
  }
  if (!res || !res.ok) return { status: 'error' };
  let text: string;
  try {
    text = await res.text();
  } catch {
    return { status: 'error' };
  }
  if (!text || !text.trim()) return { status: 'empty' };
  return { status: 'ok', text };
}

/**
 * 캐시된 lrc 가사 텍스트 조회(네트워크 없음) — 메모리 맵 → IndexedDB(`kind: 'lrc'`) 순.
 * 캐시에 없거나 `blob:` · `data:` URL 이면 null.
 */
export async function getCachedLrcText(track: Track | null | undefined): Promise<string | null> {
  if (!track || !track.lrcUrl || isInlineOrBlobUrl(track.lrcUrl)) return null;
  const key = mediaCacheKey(track, 'lrc');
  const mem = lrcTexts.get(key);
  if (mem) {
    void openDb().then((db) => (db ? idbTouch(db, key) : undefined));
    return mem.text;
  }
  const db = await openDb();
  if (!db) return null;
  const rec = await idbGet(db, key);
  if (!rec || !rec.blob) return null;
  try {
    const text = await rec.blob.text();
    if (!text) return null;
    lrcTexts.set(key, { text, trackId: track.id });
    void idbTouch(db, key);
    return text;
  } catch {
    return null;
  }
}

/**
 * PR #24 — 가사 로드(상태 구분) — 읽기 전용 가사 모달 전용.
 *  · 인라인 `track.lrcText` → 즉시 `ok` (네트워크 · IndexedDB 불필요)
 *  · `track.hasLyrics === false` → `none` (가사 없음 안내)
 *  · URL 가사는 기존 `dmp_media_cache_v1` `lrc` 레코드(메모리 → IndexedDB)를 100% 재사용하고,
 *    없을 때만 fetch → 성공(비어 있지 않은 본문)일 때만 `text/plain; charset=utf-8` Blob 저장.
 *  · 실패(네트워크 · HTTP · CORS)는 `error` — 빈 가사로 영구 캐시하지 않는다(재시도 가능).
 */
export function loadLrcForTrack(track: Track | null | undefined): Promise<LrcLoadResult> {
  if (!track) return Promise.resolve({ status: 'none' });
  if (typeof track.lrcText === 'string' && track.lrcText.trim()) return Promise.resolve({ status: 'ok', text: track.lrcText });
  if (track.hasLyrics === false) return Promise.resolve({ status: 'none' });
  const url = track.lrcUrl || '';
  if (!url) return Promise.resolve({ status: 'none' });
  if (isInlineOrBlobUrl(url)) return fetchLrcResult(url);
  const key = mediaCacheKey(track, 'lrc');
  const running = inflightLrc.get(key);
  if (running) return running;
  const job = (async (): Promise<LrcLoadResult> => {
    try {
      const cached = await getCachedLrcText(track);
      if (cached != null) return { status: 'ok', text: cached };
      const fetched = await fetchLrcResult(url);
      if (fetched.status !== 'ok') return fetched;
      const text = fetched.text;
      lrcTexts.set(key, { text, trackId: track.id });
      // PR #26 — 메모리 저장 직후 가사를 즉시 반환 · idbPut + enforceCap 은 백그라운드(fire-and-forget)
      const blob = new Blob([text], { type: LRC_CONTENT_TYPE });
      persistInBackground({
        key,
        trackId: track.id,
        kind: 'lrc',
        blob,
        size: blob.size,
        contentType: LRC_CONTENT_TYPE,
        lastUsedAt: Date.now(),
      });
      return { status: 'ok', text };
    } catch {
      return { status: 'error' };
    } finally {
      inflightLrc.delete(key);
    }
  })();
  inflightLrc.set(key, job);
  return job;
}

/**
 * lrc 가사 로드 — 메모리 → IndexedDB 히트 시 네트워크 재요청 0회로 즉시 반환.
 * 없으면 fetch → `text/plain; charset=utf-8` Blob 저장 후 텍스트 반환.
 * 실패(오프라인 · CORS · IndexedDB 불가) · 빈 가사는 null(호출부가 빈 가사 폴백 · 예외 없음 · 빈 값 미캐시).
 */
export function fetchAndCacheLrc(track: Track | null | undefined): Promise<string | null> {
  return loadLrcForTrack(track)
    .then((res) => (res.status === 'ok' ? res.text : null))
    .catch(() => null);
}

/**
 * 조용한 백그라운드 프리페치 — 오디오 · 자켓 · lrc 3종 대상, 에러 무시.
 * 비공개 인증 `blob:` · `data:` URL 은 저장 제외.
 */
export function prefetchTrackMedia(track: Track | null | undefined): void {
  if (!track) return;
  const targets: Array<[MediaCacheKind, string]> = [
    ['audio', track.audioSrc || ''],
    ['jacket', track.jacketSrc || ''],
    ['lrc', track.lrcUrl || ''],
  ];
  for (const [kind, url] of targets) {
    if (!url || isInlineOrBlobUrl(url)) continue;
    const key = mediaCacheKey(track, kind);
    if (kind === 'lrc') {
      if (lrcTexts.has(key) || inflightLrc.has(key)) continue;
      void fetchAndCacheLrc(track).catch(() => undefined);
      continue;
    }
    if (objectUrls.has(key) || inflight.has(key)) continue;
    void fetchAndCacheMedia(key, track.id, kind, url).catch(() => undefined);
  }
}

/** 트랙 삭제/수정 시 해당 trackId 항목 전부 삭제 + Object URL revoke */
export async function evictTrackMedia(trackId: string): Promise<void> {
  if (!trackId) return;
  try {
    for (const [key, meta] of Array.from(objectUrls.entries())) {
      if (meta.trackId === trackId) revokeObjectUrl(key);
    }
    for (const [key, meta] of Array.from(lrcTexts.entries())) {
      if (meta.trackId === trackId) lrcTexts.delete(key);
    }
    const db = await openDb();
    if (!db) return;
    const all = await idbGetAll(db);
    const keys = all.filter((r) => r.trackId === trackId).map((r) => r.key);
    await idbDeleteMany(db, keys);
  } catch {
    /* ignore */
  }
}

/**
 * P0-② · P1-⑥ — “로컬캐시 초기화” 전용: 메모리 맵 · 열린 IndexedDB 연결 · `dmp_media_cache_v1` DB 자체를 삭제한다.
 *  · 열린 연결을 먼저 닫아 `deleteDatabase` 가 blocked 로 멈추지 않게 하고, 짧은 타임아웃 안전 가드로
 *    blocked/오류가 나도 호출부가 무한 대기하지 않게 한다(실패는 조용히 삼킴 · 예외 없음).
 */
export async function clearMediaCache(timeoutMs = 600): Promise<void> {
  try {
    for (const key of Array.from(objectUrls.keys())) revokeObjectUrl(key);
    lrcTexts.clear();
    inflight.clear();
    inflightLrc.clear();
    const prev = dbPromise;
    dbPromise = null;
    if (prev) {
      try {
        const db = await prev;
        try {
          db?.close();
        } catch {
          /* ignore */
        }
      } catch {
        /* ignore */
      }
    }
    if (typeof indexedDB === 'undefined' || !indexedDB) return;
    await new Promise<void>((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const done = (): void => {
        if (settled) return;
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        resolve();
      };
      timer = setTimeout(done, timeoutMs);
      try {
        const req = indexedDB.deleteDatabase(MEDIA_CACHE_DB);
        req.onsuccess = done;
        req.onerror = done;
        req.onblocked = done;
      } catch {
        done();
      }
    });
  } catch {
    /* ignore */
  }
}

/** 검증 · 디버그용 캐시 통계 */
export async function getCacheStats(): Promise<{ count: number; totalBytes: number }> {
  try {
    const db = await openDb();
    if (!db) return { count: 0, totalBytes: 0 };
    const all = await idbGetAll(db);
    return {
      count: all.length,
      totalBytes: all.reduce((sum, r) => sum + recordBytes(r), 0),
    };
  } catch {
    return { count: 0, totalBytes: 0 };
  }
}
