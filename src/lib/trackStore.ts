/**
 * trackStore — 《Daily Music Player》 Step 2 (HQ PR #52 백엔드 계약)
 *
 *  · 업로드   : Callable `createTrackUploadUrl`({ trackId, fileName, contentType, sizeBytes, visibility })
 *               → 반환된 resumable 세션 `uploadUrl` 로 클라이언트가 1회 `PUT` (미디어 · 자켓 · 가사 각각)
 *                 자켓은 `compressJacketImage`(imageCompress.ts)로 WebP 압축된 결과물(≤2MB)이 들어오며 여기서 최종 크기를 다시 검증한다.
 *                 가사는 `.lrc` · `.txt` 모두 허용하고 Storage 에는 기존대로 `lyrics.lrc`(`text/plain`) 로 올린다(HQ 규칙 호환).
 *               → Firestore `tracks/{trackId}` `setDoc` (authorUid · title · visibility · mediaType · createdAt 필수)
 *  · 공개 범위 : Callable `updateTrackVisibility` (Storage customMetadata.visibility 동기화) + `updateDoc`
 *  · 삭제     : `deleteDoc` + Callable `deleteTrackMedia` (`music/{uid}/{trackId}/` 정리 · `onTrackDeleted` 트리거가 안전망)
 *               PR #20 — 관리자 타인 곡 삭제: Callable `deleteSongAndEtcByAdmin({ trackId })` (HQ 서버가 Storage · 댓글 · 트랙 문서 삭제)
 *  · 공개 범위: PR #20 — `setTrackVisibility(track, next, { admin })` — 본인 곡은 기존 경로(updateTrackVisibility → updateDoc),
 *               관리자의 타인 곡 전환은 클라이언트 updateDoc 을 생략하고 HQ `updateTrackVisibility` 만 호출
 *               (HQ 서버가 Storage metadata.visibility + tracks/{trackId}.visibility 를 원자적으로 갱신)
 *  · 메모     : 원곡 작성자만 `tracks/{trackId}.memo` 를 `updateDoc` (≤2,000자)
 *  · 비공개 미디어: Storage 규칙상 비공개 파일은 작성자 본인만 읽는다 → Storage SDK `getBlob` + object URL 로 재생·표시
 *
 *  업로드 세션 · Storage 경로 · 크기 · contentType 검증은 모두 Cloud Functions(서버)가 다시 한다.
 *  여기의 검증은 UX 용(같은 규칙의 사본)이며, 실패는 `TrackError(i18nKey)` 로 돌려준다.
 */

import {
  TRACKS_COLLECTION,
  firebaseStorageUrl,
  getFirebase,
} from './firebase';
import { evictTrackMedia } from './mediaCache';
import { parseVerseRef } from './verseRefParser';
import type {
  AuthUser,
  MediaType,
  Track,
  TrackStoragePaths,
  TrackVisibility,
} from '../types/dmp';

/* ------------------------------------------------------------------ *
 * 상수 — HQ PR #52 Functions · Firestore 규칙과 같은 값
 * ------------------------------------------------------------------ */

export const TRACK_TITLE_MAX = 120;
export const TRACK_ARTIST_MAX = 80;
export const TRACK_MEMO_MAX = 2000;
/** PR #23 — HQ `updateTrackMeta` 화이트리스트 한도 */
export const TRACK_VERSE_REF_MAX = 120;
export const TRACK_PACK_MAX = 60;
export const MEDIA_MAX_BYTES = 5 * 1024 * 1024;
export const JACKET_MAX_BYTES = 2 * 1024 * 1024;
/** PR #8 — 압축 전 원본 자켓 선택 한도(10MB). 최종 업로드 파일은 반드시 `JACKET_MAX_BYTES`(2MB) 이하 */
export const JACKET_INPUT_MAX_BYTES = 10 * 1024 * 1024;
export const LRC_MAX_BYTES = 64 * 1024;

const CALL_TIMEOUT_MS = 30000;
/** PR #13 — 5MB 이하 대용량 MP3 업로드가 120초에 자주 걸려 실패 → 300초(5분)로 완화 (5MB 파일 제한은 그대로) */
const UPLOAD_TIMEOUT_MS = 300000;

type FileLike = { name: string; size: number; type?: string };

interface MediaKind {
  ext: string;
  contentType: string;
  mediaType: MediaType;
  /** 서버 fileName 검증(`^[A-Za-z0-9._-]{1,120}$`)을 통과하는 ASCII 파일명 */
  uploadName: string;
}

const MEDIA_KINDS: Record<string, MediaKind> = {
  mp3: { ext: 'mp3', contentType: 'audio/mpeg', mediaType: 'audio', uploadName: 'media.mp3' },
  m4a: { ext: 'm4a', contentType: 'audio/mp4', mediaType: 'audio', uploadName: 'media.m4a' },
  mp4: { ext: 'mp4', contentType: 'video/mp4', mediaType: 'video', uploadName: 'media.mp4' },
  webm: { ext: 'webm', contentType: 'video/webm', mediaType: 'video', uploadName: 'media.webm' },
};

interface ImageKind {
  contentType: string;
  uploadName: string;
}

const IMAGE_KINDS: Record<string, ImageKind> = {
  webp: { contentType: 'image/webp', uploadName: 'jacket.webp' },
  jpg: { contentType: 'image/jpeg', uploadName: 'jacket.jpg' },
  jpeg: { contentType: 'image/jpeg', uploadName: 'jacket.jpg' },
  png: { contentType: 'image/png', uploadName: 'jacket.png' },
};

function extOf(name: string): string {
  const lower = String(name || '').toLowerCase();
  const dot = lower.lastIndexOf('.');
  return dot >= 0 ? lower.slice(dot + 1) : '';
}

export function mediaKindOf(file: FileLike | null | undefined): MediaKind | null {
  if (!file) return null;
  return MEDIA_KINDS[extOf(file.name)] ?? null;
}

function imageKindOf(file: FileLike | null | undefined): ImageKind | null {
  if (!file) return null;
  return IMAGE_KINDS[extOf(file.name)] ?? null;
}

/** 가사 파일 확장자 — 싱크 `.lrc` 와 일반 텍스트 `.txt` 모두 허용(서버에는 `lyrics.lrc` · `text/plain` 로 올린다) */
const LRC_EXTENSIONS = ['lrc', 'txt'];

function isLrcFile(file: FileLike | null | undefined): boolean {
  return !!file && LRC_EXTENSIONS.includes(extOf(file.name));
}

/* ------------------------------------------------------------------ *
 * 오류
 * ------------------------------------------------------------------ */

export class TrackError extends Error {
  /** UI 가 t(i18nKey) 로 보여 줄 키 */
  i18nKey: string;
  code: string;
  constructor(i18nKey: string, code = 'track-error') {
    super(i18nKey);
    this.name = 'TrackError';
    this.i18nKey = i18nKey;
    this.code = code;
  }
}

function errCode(err: unknown): string {
  const e = err as { code?: string; message?: string; name?: string } | null;
  if (!e) return '';
  if (e.name === 'TimeoutError' || e.code === 'timeout') return 'timeout';
  return String(e.code || e.message || '').toLowerCase();
}

/** 업로드 · Functions 오류 → i18n 키 */
export function uploadErrorKey(err: unknown, fallback = 'uploadErrGeneric'): string {
  if (err instanceof TrackError) return err.i18nKey;
  const code = errCode(err);
  if (code.includes('permission-denied') || code.includes('unauthenticated') || code.includes('auth-required')) {
    return 'uploadErrLoginRequired';
  }
  if (code.includes('invalid-argument') || code.includes('failed-precondition') || code.includes('out-of-range')) {
    return fallback;
  }
  if (code.includes('timeout') || code.includes('deadline-exceeded') || code.includes('unavailable') || code.includes('offline') || code.includes('network')) {
    return 'uploadErrNetwork';
  }
  return fallback;
}

/** 공개 범위 변경 오류 키 */
export function visibilityErrorKey(err: unknown): string {
  if (err instanceof TrackError) return err.i18nKey;
  const code = errCode(err);
  if (code.includes('permission-denied') || code.includes('unauthenticated')) return 'uploadErrLoginRequired';
  if (code.includes('timeout') || code.includes('unavailable') || code.includes('offline') || code.includes('network')) return 'uploadErrNetwork';
  return 'visChangeError';
}

/** 삭제 오류 키 */
export function deleteErrorKey(err: unknown): string {
  if (err instanceof TrackError) return err.i18nKey;
  const code = errCode(err);
  if (code.includes('permission-denied') || code.includes('unauthenticated')) return 'uploadErrLoginRequired';
  if (code.includes('timeout') || code.includes('unavailable') || code.includes('offline') || code.includes('network')) return 'uploadErrNetwork';
  return 'trackDeleteError';
}

/** PR #20 — 관리자 삭제 · 관리자 공개 범위 전환 오류 키 */
export function adminDeleteErrorKey(err: unknown): string {
  if (err instanceof TrackError) return err.i18nKey;
  const code = errCode(err);
  if (code.includes('permission-denied') || code.includes('unauthenticated')) return 'adminPermissionError';
  if (code.includes('not-found')) return 'adminDeleteNotFound';
  if (code.includes('timeout') || code.includes('unavailable') || code.includes('offline') || code.includes('network')) return 'uploadErrNetwork';
  return 'adminDeleteError';
}

/** PR #20 — 관리자 타인 곡 공개 범위 전환 오류 키 */
export function adminVisibilityErrorKey(err: unknown): string {
  if (err instanceof TrackError) return err.i18nKey;
  const code = errCode(err);
  if (code.includes('permission-denied') || code.includes('unauthenticated')) return 'adminPermissionError';
  if (code.includes('not-found')) return 'adminDeleteNotFound';
  if (code.includes('timeout') || code.includes('unavailable') || code.includes('offline') || code.includes('network')) return 'uploadErrNetwork';
  return 'visChangeError';
}

/** PR #23 — 곡 정보(메타) 수정 오류 키 — HQ `updateTrackMeta` 오류 코드 매핑 */
export function trackMetaErrorKey(err: unknown): string {
  if (err instanceof TrackError) return err.i18nKey;
  const code = errCode(err);
  if (code.includes('permission-denied')) return 'editErrPermission';
  if (code.includes('unauthenticated') || code.includes('auth-required')) return 'uploadErrLoginRequired';
  if (code.includes('invalid-argument') || code.includes('failed-precondition') || code.includes('out-of-range')) return 'editErrInvalid';
  if (code.includes('not-found')) return 'editErrNotFound';
  if (code.includes('timeout') || code.includes('deadline-exceeded') || code.includes('unavailable') || code.includes('offline') || code.includes('network')) {
    return 'editErrNetwork';
  }
  return 'editErrGeneric';
}

/* ------------------------------------------------------------------ *
 * 공통 유틸
 * ------------------------------------------------------------------ */

function withTimeout<T>(promise: Promise<T> | T, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let done = false;
    const timer = window.setTimeout(() => {
      if (done) return;
      done = true;
      const e = new Error('track timeout') as Error & { code?: string };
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

/** Cloud Functions Callable 호출 (asia-northeast3) */
async function callFn<T>(name: string, data: Record<string, unknown>, timeoutMs = CALL_TIMEOUT_MS): Promise<T> {
  const fb = await getFirebase();
  const callable = fb.fnMod.httpsCallable(fb.functions, name);
  const res = await withTimeout(Promise.resolve(callable(data)), timeoutMs);
  return (((res as { data?: T } | null)?.data ?? {}) as T);
}

/** 서버 trackId 검증(`^[A-Za-z0-9_-]{4,80}$`)에 맞는 새 문서 ID */
export function makeTrackId(): string {
  let rand = '';
  try {
    const arr = new Uint8Array(5);
    window.crypto.getRandomValues(arr);
    rand = Array.from(arr, (b) => b.toString(36).padStart(2, '0').slice(-2)).join('');
  } catch {
    rand = Math.random().toString(36).slice(2, 10);
  }
  return `t${Date.now().toString(36)}${rand}`.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60);
}

/** UI 표시용 바이트 문자열 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/* ------------------------------------------------------------------ *
 * 업로드 폼 검증 (UX 사본)
 * ------------------------------------------------------------------ */

export interface UploadFormValues {
  title: string;
  artist: string;
  memo: string;
  visibility: TrackVisibility;
  mediaFile: File | null;
  jacketFile: File | null;
  lrcFile: File | null;
  /** PR #15 — 성구 참조(선택). 예 `1 Corinthians 2:12` · `고전 2:12` → `verseKey` 도 함께 저장 */
  verseRef?: string;
  /** PR #17 — 정본 verse-index 자동완성으로 고른 표준 키(선택). 있으면 파생보다 우선 저장 */
  verseKey?: string;
  /** PR #15 — 팩(선택). 예 `tms60-26` */
  pack?: string;
  /** PR #15 — 원본 미디어 파일명(선택). 예 `dbt60-2026-12-29-tms60-26-1cor2-12.mp3` */
  originalFileName?: string;
}

export function validateMediaFile(file: FileLike | null | undefined): string | null {
  if (!file) return 'uploadErrMediaRequired';
  if (!mediaKindOf(file)) return 'uploadErrMediaType';
  if (file.size < 1 || file.size > MEDIA_MAX_BYTES) return 'uploadErrMediaSize';
  return null;
}

/** 최종 업로드 자켓 검증 — 압축 결과가 `JACKET_MAX_BYTES`(2MB) 이하인지 (HQ 서버 제한과 같은 값) */
export function validateJacketFile(file: FileLike | null | undefined): string | null {
  if (!file) return null;
  if (!imageKindOf(file)) return 'uploadErrJacketType';
  if (file.size < 1 || file.size > JACKET_MAX_BYTES) return 'uploadErrJacketSize';
  return null;
}

/**
 * 압축 전 원본 자켓 검증 (PR #8) — 2MB 보다 큰 원본도 `JACKET_INPUT_MAX_BYTES`(10MB) 까지 허용한다.
 * 선택 후 `compressJacketImage` 가 WebP 압축 → 최종 파일은 `validateJacketFile`(2MB) 을 다시 통과해야 업로드된다.
 */
export function validateJacketSourceFile(file: FileLike | null | undefined): string | null {
  if (!file) return null;
  if (!imageKindOf(file)) return 'uploadErrJacketType';
  if (file.size < 1 || file.size > JACKET_INPUT_MAX_BYTES) return 'uploadErrJacketSourceSize';
  return null;
}

export function validateLrcFile(file: FileLike | null | undefined): string | null {
  if (!file) return null;
  if (!isLrcFile(file)) return 'uploadErrLrcType';
  if (file.size < 1 || file.size > LRC_MAX_BYTES) return 'uploadErrLrcSize';
  return null;
}

/** 첫 번째 오류의 i18n 키 (통과면 null) */
export function validateUploadForm(v: UploadFormValues): string | null {
  const title = v.title.trim();
  if (!title) return 'uploadErrTitleRequired';
  if (title.length > TRACK_TITLE_MAX) return 'uploadErrTitleLong';
  if (v.artist.trim().length > TRACK_ARTIST_MAX) return 'uploadErrArtistLong';
  if (v.memo.length > TRACK_MEMO_MAX) return 'uploadErrMemoLong';
  if (v.visibility !== 'public' && v.visibility !== 'private') return 'uploadErrGeneric';
  return validateMediaFile(v.mediaFile) ?? validateJacketFile(v.jacketFile) ?? validateLrcFile(v.lrcFile);
}

/* ------------------------------------------------------------------ *
 * 업로드
 * ------------------------------------------------------------------ */

export type UploadStage = 'media' | 'jacket' | 'lrc' | 'doc';
export type UploadStageStatus = 'idle' | 'working' | 'done' | 'skipped' | 'failed';
export type UploadProgressFn = (stage: UploadStage, status: UploadStageStatus) => void;

export interface UploadTrackInput extends UploadFormValues {
  user: AuthUser;
  /** PR #12 — 자켓 WCAG 상대 휘도(<0.45) 분석 결과. boolean 이면 `tracks/{id}.isDark` 로 저장 */
  jacketIsDark?: boolean;
  onProgress?: UploadProgressFn;
}

export interface UploadTrackResult {
  track: Track;
}

interface CreateUploadUrlResponse {
  ok?: boolean;
  path?: string;
  uploadUrl?: string;
  method?: string;
  headers?: Record<string, string>;
  contentType?: string;
  visibility?: string;
}

async function uploadOne(
  trackId: string,
  fileName: string,
  contentType: string,
  file: File,
  visibility: TrackVisibility
): Promise<{ path: string; url: string }> {
  const meta = await callFn<CreateUploadUrlResponse>('createTrackUploadUrl', {
    trackId,
    fileName,
    contentType,
    sizeBytes: file.size,
    visibility,
  });
  if (!meta || !meta.uploadUrl || !meta.path) throw new TrackError('uploadErrGeneric', 'upload-session-missing');
  const method = (meta.method || 'PUT').toUpperCase();
  const res = await withTimeout(
    fetch(meta.uploadUrl, {
      method,
      headers: meta.headers ?? { 'Content-Type': contentType },
      body: file,
    }),
    UPLOAD_TIMEOUT_MS
  );
  if (!res.ok) {
    throw new TrackError('uploadErrNetwork', `upload-http-${res.status}`);
  }
  return { path: meta.path, url: firebaseStorageUrl(meta.path) };
}

/** 업로드 파일의 길이(초)를 브라우저 메타데이터로 읽는다 — 실패하면 undefined (durationSec 선택 필드) */
function readMediaDuration(file: File, mediaType: MediaType): Promise<number | undefined> {
  return new Promise<number | undefined>((resolve) => {
    let objectUrl = '';
    let settled = false;
    const el = document.createElement(mediaType === 'video' ? 'video' : 'audio');
    const timer = window.setTimeout(() => finish(undefined), 3000);
    function finish(sec: number | undefined): void {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      try {
        el.removeAttribute('src');
        el.load();
      } catch {
        /* ignore */
      }
      if (objectUrl) {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch {
          /* ignore */
        }
      }
      resolve(sec);
    }
    try {
      objectUrl = URL.createObjectURL(file);
    } catch {
      finish(undefined);
      return;
    }
    el.preload = 'metadata';
    el.onloadedmetadata = () => {
      const d = el.duration;
      finish(Number.isFinite(d) && d > 0 && d <= 86400 ? Math.round(d * 1000) / 1000 : undefined);
    };
    el.onerror = () => finish(undefined);
    el.src = objectUrl;
  });
}

/**
 * 부분 업로드 정리 (P0-①) — 미디어 PUT 성공 뒤 자켓 · 가사 PUT 이나 `setDoc` 이 실패하면
 * 이미 Storage 에 올라간 파일(최대 ~7MB/건)이 고아로 남지 않도록 지운다.
 * HQ `deleteTrackMedia`(`handleDeleteTrackMedia`)는 `tracks/{trackId}` 문서가 아직 없어도
 * 서버가 본인 접두사 `music/{uid}/{trackId}/` 만 지우므로(문서가 있으면 authorUid 본인 확인) 부분 업로드에도 그대로 쓸 수 있다.
 * 정리 실패는 조용히 삼켜 원래 업로드 오류(i18nKey · code)를 덮지 않는다.
 */
async function cleanupPartialUpload(trackId: string): Promise<void> {
  try {
    await callFn('deleteTrackMedia', { trackId }, 15000);
  } catch {
    /* ignore — 정리 실패가 원래 오류 원인/토스트를 덮지 않는다 */
  }
}

/**
 * 업로드 전체 흐름 — createTrackUploadUrl → PUT → (자켓 · 가사 .lrc/.txt) → tracks/{trackId} setDoc.
 * 성공하면 목록에 바로 넣을 수 있는 Track(createdAt = 현재 시각) 을 돌려준다.
 */
export async function uploadTrack(input: UploadTrackInput): Promise<UploadTrackResult> {
  const invErr = validateUploadForm(input);
  if (invErr) throw new TrackError(invErr);
  if (!input.user || !input.user.uid) throw new TrackError('uploadErrLoginRequired', 'auth-required');

  const media = input.mediaFile as File;
  const mediaKind = mediaKindOf(media) as MediaKind;
  const jacket = input.jacketFile;
  const jacketKind = imageKindOf(jacket);
  const lrc = input.lrcFile;
  const progress: UploadProgressFn = input.onProgress ?? (() => undefined);
  const trackId = makeTrackId();
  const visibility: TrackVisibility = input.visibility;
  const paths: TrackStoragePaths = {};

  /* 1) 미디어 (필수) */
  progress('media', 'working');
  try {
    const up = await uploadOne(trackId, mediaKind.uploadName, mediaKind.contentType, media, visibility);
    paths.media = up.path;
  } catch (e) {
    progress('media', 'failed');
    throw new TrackError(uploadErrorKey(e));
  }
  progress('media', 'done');

  /* 2) 자켓 이미지 (선택) — 클라이언트 WebP 압축 결과(≤2MB)만 들어온다. validateUploadForm 이 최종 크기를 방어적으로 재검증 */
  if (jacket && jacketKind) {
    progress('jacket', 'working');
    try {
      const up = await uploadOne(trackId, jacketKind.uploadName, jacketKind.contentType, jacket, visibility);
      paths.jacket = up.path;
    } catch (e) {
      progress('jacket', 'failed');
      /* 부분 업로드 정리 — 이미 올라간 미디어(+자켓 일부) 고아 제거 */
      await cleanupPartialUpload(trackId);
      throw new TrackError(uploadErrorKey(e));
    }
    progress('jacket', 'done');
  } else {
    progress('jacket', 'skipped');
  }

  /* 3) 가사 .lrc / .txt (선택) — 문자열도 문서에 함께 저장한다. Storage 파일명은 HQ 규칙에 맞춰 lyrics.lrc 고정 */
  let lrcText: string | undefined;
  if (lrc) {
    progress('lrc', 'working');
    try {
      lrcText = await lrc.text();
      const up = await uploadOne(trackId, 'lyrics.lrc', 'text/plain', lrc, visibility);
      paths.lrc = up.path;
    } catch (e) {
      progress('lrc', 'failed');
      /* 부분 업로드 정리 — 이미 올라간 미디어 · 자켓 고아 제거 */
      await cleanupPartialUpload(trackId);
      throw new TrackError(uploadErrorKey(e));
    }
    progress('lrc', 'done');
  } else {
    progress('lrc', 'skipped');
  }

  /* 4) 곡 정보 문서 */
  progress('doc', 'working');
  const durationSec = await readMediaDuration(media, mediaKind.mediaType);
  const mediaUrl = paths.media ? firebaseStorageUrl(paths.media) : '';
  const jacketUrl = paths.jacket ? firebaseStorageUrl(paths.jacket) : '';
  const lrcUrl = paths.lrc ? firebaseStorageUrl(paths.lrc) : '';
  const title = input.title.trim();
  const artist = input.artist.trim();
  const memo = input.memo.trim();
  /* PR #15 — 성구 메타(선택): verseRef 가 있으면 표준 verseKey 도 파서로 파생 저장 · 규칙(`hasOnly` 없음) 변경 0건 */
  const verseRef = String(input.verseRef ?? '').trim();
  const pack = String(input.pack ?? '').trim();
  const originalFileName = String(input.originalFileName ?? '').trim().slice(0, 200);
  /* PR #17 — 자동완성으로 고른 정본 표준 키가 있으면 우선 저장, 없으면 기존처럼 verseRef 에서 파생 */
  const explicitVerseKey = String(input.verseKey ?? '').trim().toLowerCase();
  const verseKey = explicitVerseKey || (verseRef ? parseVerseRef(verseRef).verseKey : null);
  try {
    const fb = await getFirebase();
    const F = fb.fsMod;
    const docData: Record<string, unknown> = {
      authorUid: input.user.uid,
      title,
      visibility,
      mediaType: mediaKind.mediaType,
      createdAt: F.serverTimestamp(),
      audioUrl: mediaUrl,
      storagePaths: paths,
    };
    if (artist) docData.artist = artist;
    if (memo) docData.memo = memo;
    if (typeof durationSec === 'number') docData.durationSec = durationSec;
    if (mediaKind.mediaType === 'video') docData.videoUrl = mediaUrl;
    if (jacketUrl) docData.jacketUrl = jacketUrl;
    /* PR #12 — 자켓 isDark 는 선택 필드(boolean)일 때만 저장 · firestore.rules 변경 0건(유연 스키마) */
    if (typeof input.jacketIsDark === 'boolean') docData.isDark = input.jacketIsDark;
    /* PR #15 — 성구 메타(선택) — 선택 필드만 저장 · firestore.rules 변경 0건(유연 스키마) */
    if (verseRef) docData.verseRef = verseRef;
    if (verseKey) docData.verseKey = verseKey;
    if (pack) docData.pack = pack;
    if (originalFileName) docData.originalFileName = originalFileName;
    if (lrcText) {
      docData.lrc = lrcText;
      if (lrcUrl) docData.lrcUrl = lrcUrl;
    }
    await withTimeout(Promise.resolve(F.setDoc(F.doc(fb.db, TRACKS_COLLECTION, trackId), docData)), CALL_TIMEOUT_MS);
  } catch (e) {
    progress('doc', 'failed');
    /* 문서 생성 실패 — 올린 파일은 정리 시도(고아 0건) */
    await cleanupPartialUpload(trackId);
    throw new TrackError(uploadErrorKey(e));
  }
  progress('doc', 'done');

  const now = Date.now();
  const track: Track = {
    id: `fs-${trackId}`,
    docId: trackId,
    title,
    artist,
    audioSrc: mediaUrl,
    jacketSrc: jacketUrl,
    videoSrc: mediaKind.mediaType === 'video' ? mediaUrl : undefined,
    lrcText,
    lrcUrl: lrcText ? undefined : lrcUrl || undefined,
    durationSec: typeof durationSec === 'number' ? durationSec : undefined,
    source: 'firestore',
    createdAt: now,
    authorUid: input.user.uid,
    visibility,
    mediaType: mediaKind.mediaType,
    memo: memo || undefined,
    isDark: typeof input.jacketIsDark === 'boolean' ? input.jacketIsDark : undefined,
    verseKey: verseKey || undefined,
    verseRef: verseRef || undefined,
    pack: pack || undefined,
    originalFileName: originalFileName || undefined,
    storagePaths: paths,
  };
  return { track };
}

/* ------------------------------------------------------------------ *
 * 공개 범위 변경 · 삭제 · 메모
 * ------------------------------------------------------------------ */

function requireDocId(track: Track): string {
  if (!track.docId) throw new TrackError('uploadErrGeneric', 'missing-doc-id');
  return track.docId;
}

/**
 * 🌐 공개 ↔ 🔒 비공개 (PR #16 → PR #20 확장).
 *
 *  · 본인 곡(기본): Callable `updateTrackVisibility` (Storage customMetadata) → Firestore `updateDoc`.
 *    문서 갱신이 실패하면 Storage 메타데이터를 원래 값으로 되돌리려 시도한다(불일치 방지).
 *  · 관리자 타인 곡(`{ admin: true }`): Firestore 규칙상 타인 곡 쓰기가 차단되므로 클라이언트 `updateDoc` 을 생략하고
 *    HQ Callable `updateTrackVisibility({ trackId, visibility })` 만 호출한다.
 *    (HQ 서버가 Storage metadata.visibility + Firestore tracks/{trackId}.visibility 를 원자적으로 갱신 — 관리자 확장 배포 후 동작)
 */
export interface TrackVisibilityOptions {
  /** PR #20 — 관리자가 타인 곡을 전환할 때 true (updateDoc 생략 · HQ Callable 만 호출) */
  admin?: boolean;
}

export async function setTrackVisibility(track: Track, next: TrackVisibility, opts: TrackVisibilityOptions = {}): Promise<void> {
  const trackId = requireDocId(track);
  const prev: TrackVisibility = track.visibility === 'private' ? 'private' : 'public';
  if (next === prev) return;
  const adminMode = opts.admin === true;
  if (adminMode) {
    try {
      await callFn('updateTrackVisibility', { trackId, visibility: next });
    } catch (e) {
      throw new TrackError(adminVisibilityErrorKey(e));
    }
    void evictTrackMedia(track.id);
    return;
  }
  await callFn('updateTrackVisibility', { trackId, visibility: next });
  try {
    const fb = await getFirebase();
    const F = fb.fsMod;
    await withTimeout(Promise.resolve(F.updateDoc(F.doc(fb.db, TRACKS_COLLECTION, trackId), { visibility: next })), CALL_TIMEOUT_MS);
  } catch (e) {
    try {
      await callFn('updateTrackVisibility', { trackId, visibility: prev }, 15000);
    } catch {
      /* ignore — 문서는 그대로이므로 사용자에게 오류만 알린다 */
    }
    throw new TrackError(visibilityErrorKey(e));
  }
  // 공개 범위가 바뀌면 미디어 주소(공개 URL ↔ 인증 blob)가 달라진다 — 캐시 항목 정리
  void evictTrackMedia(track.id);
}

/** PR #16 기존 이름 호환 별칭 — `setTrackVisibility` 와 같은 함수 */
export const changeTrackVisibility = setTrackVisibility;

/** PR #20 — HQ `deleteSongAndEtcByAdmin` 반환값 (관리자 타인 곡 완전 삭제 결과) */
export interface AdminDeleteResult {
  success?: boolean;
  deletedTrackId?: string;
  authorUid?: string;
  title?: string;
  counts?: {
    storageFiles?: number;
    comments?: number;
    trackDeleted?: number;
  };
}

/**
 * PR #20 — 관리자 타인 곡 완전 삭제 — Callable `deleteSongAndEtcByAdmin({ trackId })` (30s 타임아웃).
 * HQ 서버가 권한 이중 검증(Custom Claim admin + user_profile.roles admin) 후
 * Storage `music/{authorUid}/{trackId}/` · 댓글 서브컬렉션 · `tracks/{trackId}` 문서를 삭제하고 카운트를 돌려준다.
 * 클라이언트는 문서·미디어를 직접 지우지 않는다(Firestore 규칙상 타인 곡 쓰기 불가). 성공 시 로컬 캐시만 정리한다.
 */
export async function deleteTrackByAdmin(track: Track): Promise<AdminDeleteResult> {
  const trackId = requireDocId(track);
  let res: AdminDeleteResult;
  try {
    res = await callFn<AdminDeleteResult>('deleteSongAndEtcByAdmin', { trackId }, CALL_TIMEOUT_MS);
  } catch (e) {
    throw new TrackError(adminDeleteErrorKey(e));
  }
  forgetResolvedMedia(track.id);
  void evictTrackMedia(track.id);
  return res;
}

/**
 * 곡 삭제 — Firestore `deleteDoc` 먼저(실패 시 아무것도 지워지지 않음) → Callable `deleteTrackMedia`.
 * `onTrackDeleted` 트리거가 같은 접두사 정리를 안전망으로 한 번 더 수행한다.
 */
export async function deleteTrack(track: Track): Promise<void> {
  const trackId = requireDocId(track);
  const fb = await getFirebase();
  const F = fb.fsMod;
  let skipMediaCleanup = false;
  try {
    await withTimeout(Promise.resolve(F.deleteDoc(F.doc(fb.db, TRACKS_COLLECTION, trackId))), CALL_TIMEOUT_MS);
  } catch (e) {
    const code = errCode(e);
    if (code.includes('not-found')) {
      /* PR #21 — 문서가 이미 서버에 없음: 삭제된 것으로 간주하고 로컬 정리만 계속한다 */
    } else if (
      code.includes('timeout') ||
      code.includes('deadline-exceeded') ||
      code.includes('unavailable') ||
      code.includes('offline') ||
      code.includes('network')
    ) {
      /* PR #21 — 네트워크 지연/오프라인: Firestore SDK 가 로컬 큐에 삭제를 보관하고 복구 시 재전송한다.
         서버 반영이 이미 끝났을 수 있으므로 UI·스냅샷은 즉시 정리한다(오류 토스트 없음 · Storage 는 onTrackDeleted 트리거가 정리). */
      skipMediaCleanup = true;
    } else {
      throw new TrackError(deleteErrorKey(e));
    }
  }
  if (!skipMediaCleanup) {
    try {
      await callFn('deleteTrackMedia', { trackId }, 20000);
    } catch {
      /* 문서는 이미 삭제 → onTrackDeleted 트리거가 Storage 를 정리한다 */
    }
  }
  forgetResolvedMedia(track.id);
  void evictTrackMedia(track.id);
}

/** 원곡 작성자 메모 저장 — `tracks/{trackId}.memo` (≤2,000자) */
export async function updateTrackMemo(track: Track, memo: string): Promise<string> {
  const trackId = requireDocId(track);
  const value = String(memo ?? '').trim();
  if (value.length > TRACK_MEMO_MAX) throw new TrackError('trackMemoTooLong', 'too-long');
  try {
    const fb = await getFirebase();
    const F = fb.fsMod;
    await withTimeout(Promise.resolve(F.updateDoc(F.doc(fb.db, TRACKS_COLLECTION, trackId), { memo: value })), CALL_TIMEOUT_MS);
  } catch (e) {
    throw new TrackError(e instanceof TrackError ? e.i18nKey : 'trackMemoSaveError');
  }
  return value;
}

/* ------------------------------------------------------------------ *
 * PR #23 — 곡 정보(메타) 수정 — HQ Callable `updateTrackMeta`
 * ------------------------------------------------------------------ */

/** 편집 시트가 보내는 화이트리스트 5필드 (+ P1-③ 선택적 명시 `verseKey`) — HQ `updateTrackMeta` 계약 */
export interface TrackMetaPatch {
  title: string;
  artist?: string;
  verseRef?: string;
  /** P1-③ — 자동완성으로 고른 표준 키(선택). 정의된 경우에만 서버로 전달 · undefined 면 기존 5필드 그대로 */
  verseKey?: string;
  pack?: string;
  memo?: string;
}

/** HQ `updateTrackMeta` 반환 — 서버가 정규화한 값과 원자 증가된 `revision` */
export interface TrackMetaUpdateResult {
  revision: number;
  title: string;
  artist: string;
  verseRef: string;
  verseKey: string;
  pack: string;
  memo: string;
  /** HQ 가 돌려주면 그 값(ms) · 없으면 클라이언트 수신 시각을 App 이 기록한다 */
  updatedAt?: number;
}

/** 클라이언트 UX 검증 (HQ 서버 검증의 사본) — 첫 오류의 i18n 키, 통과면 null */
export function validateTrackMetaPatch(v: TrackMetaPatch): string | null {
  const title = String(v.title ?? '').trim();
  if (!title) return 'uploadErrTitleRequired';
  if (title.length > TRACK_TITLE_MAX) return 'uploadErrTitleLong';
  if (String(v.artist ?? '').trim().length > TRACK_ARTIST_MAX) return 'uploadErrArtistLong';
  if (String(v.verseRef ?? '').trim().length > TRACK_VERSE_REF_MAX) return 'editErrVerseRefLong';
  if (String(v.pack ?? '').trim().length > TRACK_PACK_MAX) return 'editErrPackLong';
  if (String(v.memo ?? '').trim().length > TRACK_MEMO_MAX) return 'uploadErrMemoLong';
  return null;
}

interface UpdateTrackMetaResponse {
  success?: boolean;
  trackId?: string;
  revision?: number;
  title?: string;
  artist?: string;
  verseRef?: string;
  verseKey?: string;
  pack?: string;
  memo?: string;
  updatedAt?: number | string;
}

/**
 * PR #23 — 본인 또는 관리자 곡 정보 수정 — Callable `updateTrackMeta({ trackId, title, artist, verseRef, pack, memo, verseKey? })` (30초 타임아웃).
 * HQ 서버가 권한(작성자 또는 admin) · 화이트리스트 5필드(+선택적 명시 `verseKey`) 검증 · `verseKey` 재파생 · `revision` 원자 증가 · `updatedAt` 갱신을 수행한다.
 * P1-③ — `patch.verseKey` 가 정의(`string`)면 trim·소문자로 payload 에 함께 보낸다(빈 문자열 포함: 사용자가 성구 참조를 비웠을 때 서버가 재파생·비움 처리).
 *   `undefined` 면 기존 5필드 payload 그대로 보내 구버전 HQ 에서도 동작 100% 하위 호환.
 * 성공하면 서버가 돌려준 `{ revision, title, artist, verseRef, verseKey, pack, memo }` 를 반환한다.
 *   응답에 `verseKey` 가 없거나 구버전 HQ 가 아직 미배포여도 예외 없이 기존처럼 `''` 로 폴백한다.
 */
export async function updateTrackMeta(track: Track, patch: TrackMetaPatch): Promise<TrackMetaUpdateResult> {
  const trackId = requireDocId(track);
  const inv = validateTrackMetaPatch(patch);
  if (inv) throw new TrackError(inv, 'invalid-argument');
  const title = String(patch.title ?? '').trim();
  const artist = String(patch.artist ?? '').trim();
  const verseRef = String(patch.verseRef ?? '').trim();
  const pack = String(patch.pack ?? '').trim();
  const memo = String(patch.memo ?? '').trim();
  const payload: Record<string, unknown> = { trackId, title, artist, verseRef, pack, memo };
  if (typeof patch.verseKey === 'string') payload.verseKey = patch.verseKey.trim().toLowerCase();
  let res: UpdateTrackMetaResponse;
  try {
    res = await callFn<UpdateTrackMetaResponse>('updateTrackMeta', payload, CALL_TIMEOUT_MS);
  } catch (e) {
    throw new TrackError(trackMetaErrorKey(e));
  }
  const rev = Number(res?.revision);
  let updatedAt: number | undefined;
  if (typeof res?.updatedAt === 'number' && Number.isFinite(res.updatedAt)) {
    updatedAt = res.updatedAt < 1e12 ? res.updatedAt * 1000 : res.updatedAt;
  } else if (typeof res?.updatedAt === 'string' && res.updatedAt.trim()) {
    const ms = Date.parse(res.updatedAt);
    if (Number.isFinite(ms)) updatedAt = ms;
  }
  return {
    revision: Number.isFinite(rev) && rev >= 1 ? Math.floor(rev) : (track.revision ?? 1) + 1,
    title: typeof res?.title === 'string' && res.title.trim() ? res.title.trim() : title,
    artist: typeof res?.artist === 'string' ? res.artist.trim() : artist,
    verseRef: typeof res?.verseRef === 'string' ? res.verseRef.trim() : verseRef,
    verseKey: typeof res?.verseKey === 'string' ? res.verseKey.trim() : '',
    pack: typeof res?.pack === 'string' ? res.pack.trim() : pack,
    memo: typeof res?.memo === 'string' ? res.memo.trim() : memo,
    updatedAt,
  };
}

/* ------------------------------------------------------------------ *
 * 비공개 트랙 미디어 — 작성자 본인 인증(Storage SDK getBlob) → object URL
 * ------------------------------------------------------------------ */

export interface ResolvedMedia {
  audioSrc?: string;
  videoSrc?: string;
  jacketSrc?: string;
}

const resolvedCache = new Map<string, Promise<ResolvedMedia | null>>();
const resolvedUrls = new Map<string, ResolvedMedia>();

export function getResolvedMedia(trackId: string): ResolvedMedia | undefined {
  return resolvedUrls.get(trackId);
}

/** 삭제된 트랙의 object URL 정리 */
export function forgetResolvedMedia(trackId: string): void {
  const m = resolvedUrls.get(trackId);
  if (m) {
    for (const u of [m.audioSrc, m.videoSrc, m.jacketSrc]) {
      if (u && u.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(u);
        } catch {
          /* ignore */
        }
      }
    }
  }
  resolvedUrls.delete(trackId);
  resolvedCache.delete(trackId);
}

async function blobObjectUrl(path: string): Promise<string> {
  const fb = await getFirebase();
  const S = fb.stsMod;
  const blob = await withTimeout(Promise.resolve(S.getBlob(S.ref(fb.storage, path))), 20000);
  return URL.createObjectURL(blob);
}

/**
 * 비공개 트랙(작성자 본인)의 미디어 · 자켓을 인증된 Storage SDK 로 읽어 object URL 로 돌려준다.
 * 공개 트랙 · 샘플 트랙에는 쓰지 않는다(App 이 private + firestore 일 때만 호출).
 */
export function resolvePrivateMedia(track: Track): Promise<ResolvedMedia | null> {
  const cached = resolvedCache.get(track.id);
  if (cached) return cached;
  const job = (async (): Promise<ResolvedMedia | null> => {
    const paths = track.storagePaths;
    if (!paths || (!paths.media && !paths.jacket)) return null;
    const out: ResolvedMedia = {};
    if (paths.media) {
      const url = await blobObjectUrl(paths.media);
      out.audioSrc = url;
      if (track.mediaType === 'video') out.videoSrc = url;
    }
    if (paths.jacket) {
      try {
        out.jacketSrc = await blobObjectUrl(paths.jacket);
      } catch {
        /* 자켓은 선택 — 없으면 플레이스홀더 */
      }
    }
    if (!out.audioSrc && !out.jacketSrc) return null;
    resolvedUrls.set(track.id, out);
    return out;
  })();
  const guarded = job.catch(() => {
    resolvedCache.delete(track.id);
    return null;
  });
  resolvedCache.set(track.id, guarded);
  return guarded;
}
