/**
 * mediaCache — 《Daily Music Player》 PR #7 미디어 IndexedDB 캐시 (`dmp_media_cache_v1`)
 *
 *  · 목적: 오디오/자켓을 한 번 받아 두고, 트랙 전환·반복 재생 때 네트워크 없이
 *          메모리 Object URL 로 0초대 전환(iOS Safari 연속 재생의 `NotAllowedError` 완화와 짝).
 *  · DB    : `dmp_media_cache_v1` (version 1) · object store `media` (`keyPath: 'key'`, index `lastUsedAt`)
 *  · 키    : `${track.source}:${track.id}|${track.updatedAt ?? ''}|${kind}` (`kind: 'audio' | 'jacket'`)
 *  · 값    : `{ key, trackId, kind, blob, size, contentType, lastUsedAt }`
 *  · 용량  : 최대 150 MB — 초과 시 `lastUsedAt` 오래된 순 LRU 삭제
 *  · 안전  : IndexedDB 불가 · 프라이빗 모드 · CORS · 네트워크 오류는 모두 조용히 원본 URL 폴백.
 *            `blob:` · `data:` URL 은 다시 fetch 하지 않고 그대로 반환(비공개 트랙 인증 Blob 보호).
 */

import type { Track } from '../types/dmp';

export const MEDIA_CACHE_DB = 'dmp_media_cache_v1';
export const MEDIA_CACHE_STORE = 'media';
export const MEDIA_CACHE_INDEX = 'lastUsedAt';
export const MAX_CACHE_BYTES = 150 * 1024 * 1024;

export type MediaCacheKind = 'audio' | 'jacket';

export interface MediaCacheRecord {
  key: string;
  trackId: string;
  kind: MediaCacheKind;
  blob: Blob;
  size: number;
  contentType: string;
  lastUsedAt: number;
}

/** 캐시 키 — 트랙 출처 · id · updatedAt(있으면) · 종류 */
export function mediaCacheKey(track: Track, kind: MediaCacheKind): string {
  const updatedAt = (track as Track & { updatedAt?: number | string }).updatedAt ?? '';
  return `${track.source}:${track.id}|${updatedAt}|${kind}`;
}

function isInlineOrBlobUrl(url: string): boolean {
  return /^(blob:|data:)/i.test(url);
}

/* ------------------------------------------------------------------ *
 * 메모리 맵 — 같은 키에 Object URL 을 중복 생성하지 않고 재사용한다.
 * `peekCachedMediaUrl` 은 동기 lookup 이라 goTo / ended 핸들러에서 즉시 el.src 전환에 쓴다.
 * ------------------------------------------------------------------ */

const objectUrls = new Map<string, { url: string; trackId: string }>();

export function peekCachedMediaUrl(key: string): string | null {
  return objectUrls.get(key)?.url ?? null;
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
    for (const k of drop) revokeObjectUrl(k);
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
      const contentType = blob.type || res.headers.get('content-type') || (kind === 'audio' ? 'audio/mpeg' : 'image/*');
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
      try {
        const db2 = await openDb();
        if (db2) {
          await idbPut(db2, record);
          await enforceCap(db2);
        }
      } catch {
        /* IndexedDB 실패해도 이번 세션 메모리 Object URL 로 계속 재생 */
      }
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

/**
 * 조용한 백그라운드 프리페치 — 오디오 · 자켓 대상, 에러 무시.
 * 비공개 인증 `blob:` · `data:` URL 은 저장 제외.
 */
export function prefetchTrackMedia(track: Track | null | undefined): void {
  if (!track) return;
  const targets: Array<[MediaCacheKind, string]> = [
    ['audio', track.audioSrc || ''],
    ['jacket', track.jacketSrc || ''],
  ];
  for (const [kind, url] of targets) {
    if (!url || isInlineOrBlobUrl(url)) continue;
    const key = mediaCacheKey(track, kind);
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
    const db = await openDb();
    if (!db) return;
    const all = await idbGetAll(db);
    const keys = all.filter((r) => r.trackId === trackId).map((r) => r.key);
    await idbDeleteMany(db, keys);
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
