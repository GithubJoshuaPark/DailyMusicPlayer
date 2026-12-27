/** Daily Music Player 공용 타입 */

export type ThemeMode = 'light' | 'dark';
export type UiLang = 'ko' | 'en' | 'ja';
/** 반복 모드 — 반복 끔 → 한 곡 반복 → 전체 반복 */
export type RepeatMode = 'off' | 'one' | 'all';
/** 재생 속도 선택지 */
export type PlaybackRate = 0.8 | 1 | 1.25;

/** LRC 한 줄 — time 은 초 단위 */
export interface LyricLine {
  time: number;
  text: string;
}

/** `.lrc` 파싱 결과 — 메타 태그([ti:] · [ar:] · [al:] · [length:] …)와 시간순 가사 줄 */
export interface ParsedLrc {
  meta: Record<string, string>;
  lines: LyricLine[];
}

export type TrackSource = 'sample' | 'firestore';

/** 트랙 한 곡 — Firestore `tracks` 문서 또는 로컬 샘플에서 동일한 모양으로 만든다 */
export interface Track {
  id: string;
  title: string;
  artist: string;
  album?: string;
  /** MP3 재생 URL (BASE_URL 프리픽스 포함 또는 절대 URL) */
  audioSrc: string;
  /** 정사각형 자켓 이미지 URL */
  jacketSrc: string;
  /** MP4 영상 URL — 있으면 자켓 ↔ 영상 전환 버튼이 보인다 */
  videoSrc?: string;
  /** LRC 원문 문자열 (있으면 lrcUrl 보다 우선) */
  lrcText?: string;
  /** LRC 파일 URL */
  lrcUrl?: string;
  /** 길이(초) */
  durationSec?: number;
  /** 트랙 출처 (로컬 샘플 폴백 / Firestore) */
  source: TrackSource;
  createdAt?: number;
}

/** 이 기기에만 저장하는 미리보기 메모 (Step 2 에서 Firestore 로 연동) */
export interface Memo {
  id: string;
  trackId: string;
  text: string;
  createdAt: number;
}

export interface I18nPayload {
  projectId: string;
  version: number;
  updatedAt: string;
  defaultLang: string;
  langs: string[];
  strings: Record<string, Record<string, string>>;
}

export interface AuthUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  provider: 'google' | 'password' | 'unknown';
  isAdmin: boolean;
}

export type AuthStatus = 'idle' | 'initializing' | 'ready' | 'signed_out' | 'signed_in' | 'working' | 'error';

export interface AuthSnapshot {
  ready: boolean;
  status: AuthStatus;
  user: AuthUser | null;
  lastCode: string;
}

export interface AuthActionResult {
  ok: boolean;
  status: string;
  code?: string;
  email?: string;
  /** signInWithEmail · resendVerification 에서 미인증 계정일 때 true */
  needVerify?: boolean;
}
