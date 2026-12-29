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

/** `.lrc` / `.txt` 파싱 결과 — 메타 태그([ti:] · [ar:] · [al:] · [length:] …)와 시간순 가사 줄 */
export interface ParsedLrc {
  meta: Record<string, string>;
  lines: LyricLine[];
  /** 타임스탬프 없는 일반 텍스트 가사 폴백이면 true (싱크 없이 모든 줄 표시 · time 은 0) */
  plain?: boolean;
}

export type TrackSource = 'sample' | 'firestore';
/** 공개 범위 — HQ PR #52 Firestore 규칙 정본(기본 `private`) */
export type TrackVisibility = 'public' | 'private';
/** 미디어 종류 — HQ 규칙 필수 필드 */
export type MediaType = 'audio' | 'video';

/** 업로드한 Storage 객체 경로 — 비공개 트랙(작성자 본인)의 인증된 재생·표시에 쓴다 */
export interface TrackStoragePaths {
  media?: string;
  jacket?: string;
  lrc?: string;
}

/** 트랙 한 곡 — Firestore `tracks` 문서 또는 로컬 샘플에서 동일한 모양으로 만든다 */
export interface Track {
  id: string;
  /** Firestore `tracks/{docId}` 의 문서 ID (firestore 트랙에만 존재) */
  docId?: string;
  title: string;
  artist: string;
  album?: string;
  /** MP3 재생 URL (BASE_URL 프리픽스 포함 또는 절대 URL) */
  audioSrc: string;
  /** 정사각형 자켓 이미지 URL */
  jacketSrc: string;
  /** MP4/WebM 영상 URL — 있으면 자켓 ↔ 영상 전환 버튼이 보인다 */
  videoSrc?: string;
  /** LRC 원문 문자열 (있으면 lrcUrl 보다 우선) */
  lrcText?: string;
  /** LRC 파일 URL */
  lrcUrl?: string;
  /** PR #24 — 가사 유무 명시(선택 · Firestore `tracks/{docId}.hasLyrics`). false 면 가사가 없다는 안내만 보여 준다 */
  hasLyrics?: boolean;
  /** 길이(초) */
  durationSec?: number;
  /** 트랙 출처 (로컬 샘플 폴백 / Firestore) */
  source: TrackSource;
  createdAt?: number;
  /** Firestore `tracks/{docId}.authorUid` — 원곡 작성자 uid */
  authorUid?: string;
  /** Firestore `tracks/{docId}.visibility` — `public` | `private` (샘플은 공개 취급) */
  visibility?: TrackVisibility;
  /** Firestore `tracks/{docId}.mediaType` — `audio` | `video` (샘플은 audio) */
  mediaType?: MediaType;
  /** Firestore `tracks/{docId}.memo` — 원곡 작성자가 남기는 메모 (≤2,000자) */
  memo?: string;
  /** PR #12 — 자켓 WCAG 상대 휘도 < 0.45 → true(다크 테마) · 미분석 기존 트랙은 undefined */
  isDark?: boolean;
  /** PR #15 — 표준 성구 키 (소문자 영문 약어-장-절). 예: `1cor-2-12` · `1cor-2-12_13` */
  verseKey?: string;
  /** PR #15 — 성구 참조 표시. 예: `1 Corinthians 2:12` */
  verseRef?: string;
  /** PR #15 — 팩(선택). 예: `tms60-26` */
  pack?: string;
  /** PR #15 — 업로드한 미디어 원본 파일명(선택). 예: `dbt60-2026-12-29-tms60-26-1cor2-12.mp3` */
  originalFileName?: string;
  /** 업로드한 Storage 객체 경로 */
  storagePaths?: TrackStoragePaths;
  /** PR #23 — 곡별 revision (HQ `updateTrackMeta` 가 원자 증가 · 미수정 기존 곡은 없음/1) */
  revision?: number;
  /** PR #23 — 마지막 메타 수정 시각(ms) — `updateTrackMeta` 성공 시 갱신 */
  updatedAt?: number;
}

/** YouTube 형 댓글 — Firestore `tracks/{trackId}/comments/{commentId}` 정확히 5필드 */
export interface TrackComment {
  id: string;
  authorUid: string;
  /** 1~30자 */
  author: string;
  /** 1~1,000자 */
  body: string;
  /** serverTimestamp 반영 전(낙관 상태)이면 null */
  createdAt: number | null;
  updatedAt: number | null;
}

/** 이 기기에만 저장하는 미리보기 메모 (로컬 샘플 트랙 전용) */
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
