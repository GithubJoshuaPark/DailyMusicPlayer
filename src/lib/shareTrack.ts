import type { Track, UiLang } from '../types/dmp';

/**
 * shareTrack — 《Daily Music Player》 곡/앱 공유 링크 헬퍼 (2027-01-02 · 공유하기 + 딥링크)
 *
 *  · 공유 URL
 *    - Firestore 공개 곡(`source === 'firestore'` · `visibility !== 'private'` · id 있음):
 *      HQ Cloud Function `dmpShareOg` (region `asia-northeast3`) → 곡별 동적 OG 카드 + 앱 딥링크 리다이렉트.
 *      `?track=` 에는 Firestore 문서 ID(`track.docId`)를 넣는다 — HQ `dmpShareOg` 가 `tracks/{trackId}` 문서를
 *      직접 조회하므로 화면용 `track.id`(`fs-<docId>`)를 보내면 문서를 찾지 못한다(docId 없을 때만 id 폴백).
 *    - 샘플 · 비공개 · 트랙 없음: 앱 기본 주소(`DEFAULT_APP_URL`).
 *  · 공유 실행
 *    - `navigator.share` 지원 시 네이티브 공유 시트(사용자가 닫은 `AbortError` 는 조용히 무시 → `cancelled`)
 *    - 미지원/실패 시 `navigator.clipboard.writeText(url)` 폴백(→ `copied`, 토스트 “공유 링크를 복사했어요”)
 *    - 클립보드도 막히면 textarea + `execCommand('copy')` 레거시 폴백 → 그래도 실패하면 `failed`
 *  · 딥링크 `?track=` — `docId` · `id`(`fs-<docId>`) · `fs-{docId}` 어느 형식이 와도 해당 곡을 찾도록 매칭한다.
 */

export const DEFAULT_APP_URL = 'https://githubjoshuapark.github.io/DailyMusicPlayer/';
/** HQ Functions 리전 `asia-northeast3` — `pickle-prjs-dash-board/functions/index.js` REGION 과 동일 */
export const HQ_SHARE_OG_BASE = 'https://asia-northeast3-joshua-24f46.cloudfunctions.net/dmpShareOg';

/** 딥링크 `?track=` 로 허용하는 값 — 영문/숫자/`_`/`-` 1~80자 (Firestore 문서 ID · `fs-…` 형식) */
export const DEEP_LINK_TRACK_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

export type ShareOutcome = 'shared' | 'copied' | 'cancelled' | 'failed';

export interface SharePayload {
  title: string;
  text: string;
  url: string;
}

/** 공유 가능한 공개 Firestore 곡인지 — 샘플 · 비공개 · id 없음은 앱 기본 공유 대상 */
export function isShareableTrack(track: Track | null | undefined): track is Track {
  if (!track) return false;
  if (track.source !== 'firestore') return false;
  if (track.visibility === 'private') return false;
  const id = typeof track.id === 'string' ? track.id.trim() : '';
  const docId = typeof track.docId === 'string' ? track.docId.trim() : '';
  return !!(id || docId);
}

/** 공유 링크의 `?track=` 값 — HQ 가 `tracks/{trackId}` 로 조회하는 Firestore 문서 ID 우선 */
export function resolveShareTrackId(track: Track | null | undefined): string {
  if (!track) return '';
  const docId = typeof track.docId === 'string' ? track.docId.trim() : '';
  if (docId) return docId;
  return typeof track.id === 'string' ? track.id.trim() : '';
}

function normalizeShareLang(lang: UiLang | string | null | undefined): UiLang {
  return lang === 'en' || lang === 'ja' ? lang : 'ko';
}

/** encodeURIComponent + 따옴표 계열(! ' ( ) *)까지 percent-encode — HTML attribute 에 붙여도 안전 */
function encodeShareComponent(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** 공유 URL 결정 — 공개 Firestore 곡이면 곡별 OG 엔드포인트, 그 외에는 앱 기본 주소 */
export function resolveShareUrl(track: Track | null | undefined, lang: UiLang): string {
  if (!isShareableTrack(track)) return DEFAULT_APP_URL;
  const trackId = resolveShareTrackId(track);
  if (!trackId) return DEFAULT_APP_URL;
  const safeLang = normalizeShareLang(lang);
  return `${HQ_SHARE_OG_BASE}?track=${encodeShareComponent(trackId)}&lang=${encodeShareComponent(safeLang)}`;
}

/** `location.search` 에서 딥링크 `?track=` 값을 읽는다 — 형식이 맞지 않으면 null */
export function readTrackDeepLinkId(search: string | null | undefined): string | null {
  if (!search) return null;
  try {
    const raw = search.startsWith('?') ? search : `?${search}`;
    const value = new URLSearchParams(raw).get('track');
    if (!value) return null;
    const id = value.trim();
    return DEEP_LINK_TRACK_ID_RE.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** 딥링크 id 가 이 트랙의 것인지 — docId · id · `fs-{docId}` 형식 모두 허용 */
export function matchesDeepLinkTrack(track: Track | null | undefined, deepLinkId: string | null | undefined): boolean {
  if (!track || !deepLinkId) return false;
  if (track.docId && track.docId === deepLinkId) return true;
  if (track.docId && `fs-${track.docId}` === deepLinkId) return true;
  if (track.id && track.id === deepLinkId) return true;
  if (track.id && track.id === `fs-${deepLinkId}`) return true;
  return false;
}

function isAbortError(err: unknown): boolean {
  return !!err && typeof err === 'object' && (err as { name?: unknown }).name === 'AbortError';
}

function legacyCopyText(url: string): boolean {
  if (typeof document === 'undefined' || !document.body) return false;
  try {
    const ta = document.createElement('textarea');
    ta.value = url;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.left = '-1000px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, url.length);
    const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
    document.body.removeChild(ta);
    return !!ok;
  } catch {
    return false;
  }
}

async function copyShareUrl(url: string): Promise<ShareOutcome> {
  try {
    const clip = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
    if (clip && typeof clip.writeText === 'function') {
      await clip.writeText(url);
      return 'copied';
    }
  } catch {
    /* 클립보드 권한/보안 컨텍스트 실패 → 레거시 폴백 */
  }
  return legacyCopyText(url) ? 'copied' : 'failed';
}

/**
 * 공유 실행 — Web Share API 우선, 미지원/실패 시 클립보드 복사 폴백.
 *  - `shared`: 네이티브 공유 시트 완료
 *  - `cancelled`: 사용자가 공유 시트를 닫음(AbortError · 토스트 없음)
 *  - `copied`: 링크를 클립보드에 복사(토스트 “공유 링크를 복사했어요”)
 *  - `failed`: 복사까지 실패(오류 토스트)
 */
export async function shareContent(payload: SharePayload): Promise<ShareOutcome> {
  const { title, text, url } = payload;
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  if (nav && typeof nav.share === 'function') {
    try {
      await nav.share({ title, text, url });
      return 'shared';
    } catch (err) {
      if (isAbortError(err)) return 'cancelled';
      /* NotAllowedError · TypeError 등 → 클립보드 폴백 */
    }
  }
  return copyShareUrl(url);
}
