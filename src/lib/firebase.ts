/**
 * Daily Music Player — Firebase `joshua-24f46` 연동 (공용 공개 웹 클라이언트 설정 · 비밀값 없음)
 *
 *  범위 (Step 1-B + Step 2 · HQ PR #52)
 *   - Auth : Google 로그인(팝업 → 차단·미지원 시 리디렉트 폴백 · 즉시 로그인 완료) ·
 *            이메일/비밀번호 가입(인증 메일 발송 후 로그아웃) · 로그인(인증 완료 계정만) ·
 *            인증 메일 재전송 · 비밀번호 재설정 메일 · 로그아웃 · 세션 복원(onAuthStateChanged)
 *   - Firestore `tracks` 조회 : `fetchTracksFromFirestore(uid)` — HQ 규칙 정본과 일치하는 문서만 읽는다.
 *      · 공개 쿼리   `visibility == 'public'` + `orderBy('createdAt','desc')` (복합 인덱스 1)
 *      · 내 곡 쿼리  `authorUid == uid` + `orderBy('createdAt','desc')` (복합 인덱스 2 · 로그인 시)
 *      · 규칙 오류·오프라인·타임아웃이면 조용히 실패하고 App 이 로컬 샘플 트랙으로 폴백한다(콘솔 에러 없음).
 *   - 업로드 세션 · 공개 범위 · 삭제 Callable(Cloud Functions `asia-northeast3`) 과 Storage 는 `trackStore.ts` 가 호출한다.
 *
 *  SDK 는 `firebase` npm 패키지를 동적 import 하므로 첫 화면 번들에 포함되지 않는다(로그인/트랙 조회 시점에만 로드).
 */

import type { FirebaseApp } from 'firebase/app';
import type { Auth, AuthProvider, User, UserCredential } from 'firebase/auth';
import type { Firestore, QueryDocumentSnapshot, DocumentData } from 'firebase/firestore';
import type { Functions } from 'firebase/functions';
import type { FirebaseStorage } from 'firebase/storage';
import type { AuthActionResult, AuthSnapshot, AuthUser, MediaType, Track, TrackStoragePaths, TrackVisibility } from '../types/dmp';

export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyDdO7K7GsU9Z9BIJSgePHC6cvtFaqonKEs',
  authDomain: 'joshua-24f46.firebaseapp.com',
  projectId: 'joshua-24f46',
  storageBucket: 'joshua-24f46.firebasestorage.app',
  messagingSenderId: '149798099677',
  appId: '1:149798099677:web:46bf3e9cf7bcf01778d934',
} as const;

export const TRACKS_COLLECTION = 'tracks';
/** 사용자 프로필 문서 — PR #20 관리자 이중 판별(user_profile/{uid}.roles 에 'admin') */
export const USER_PROFILE_COLLECTION = 'user_profile';
/** 관리자 프로필 역할 조회 타임아웃 — 실패/누락 시 안전하게 isAdmin = false */
export const ADMIN_PROFILE_TIMEOUT_MS = 2500;
export const FIRESTORE_TIMEOUT_MS = 3500;
/** Cloud Functions 리전 — HQ PR #52 `asia-northeast3` */
export const FUNCTIONS_REGION = 'asia-northeast3';
/** 한 번에 읽는 트랙 최대 수 */
export const TRACKS_QUERY_LIMIT = 100;

type AppModule = typeof import('firebase/app');
type AuthModule = typeof import('firebase/auth');
type FsModule = typeof import('firebase/firestore');
type FnModule = typeof import('firebase/functions');
type StsModule = typeof import('firebase/storage');

export interface FirebaseCtx {
  appMod: AppModule;
  authMod: AuthModule;
  fsMod: FsModule;
  fnMod: FnModule;
  stsMod: StsModule;
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  functions: Functions;
  storage: FirebaseStorage;
}

let ctxPromise: Promise<FirebaseCtx> | null = null;
let ctx: FirebaseCtx | null = null;

/** Firebase SDK 묶음(동적 import) — Auth · Firestore · Functions(`asia-northeast3`) · Storage */
export async function getFirebase(): Promise<FirebaseCtx> {
  if (ctxPromise) return ctxPromise;
  ctxPromise = (async () => {
    const [appMod, authMod, fsMod, fnMod, stsMod] = await Promise.all([
      import('firebase/app'),
      import('firebase/auth'),
      import('firebase/firestore'),
      import('firebase/functions'),
      import('firebase/storage'),
    ]);
    const app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp({ ...FIREBASE_CONFIG });
    const c: FirebaseCtx = {
      appMod,
      authMod,
      fsMod,
      fnMod,
      stsMod,
      app,
      auth: authMod.getAuth(app),
      db: fsMod.getFirestore(app),
      functions: fnMod.getFunctions(app, FUNCTIONS_REGION),
      storage: stsMod.getStorage(app),
    };
    ctx = c;
    return c;
  })().catch((e) => {
    ctxPromise = null;
    throw e;
  });
  return ctxPromise;
}

/** 내부 Auth 흐름용 별칭 */
const getCtx = getFirebase;

/* ------------------------------------------------------------------ *
 * 오류 유틸
 * ------------------------------------------------------------------ */

interface CodedError extends Error {
  code?: string;
}

function makeErr(code: string): CodedError {
  const e = new Error(code) as CodedError;
  e.code = code;
  return e;
}

function codeOf(err: unknown): string {
  if (!err) return 'unknown';
  const e = err as { code?: string; message?: string };
  if (e.code) return String(e.code);
  if (e.message) return String(e.message);
  return 'unknown';
}

/** Firebase Auth 오류 코드 → i18n 키 (UI 는 t(key) 로 현지화 문구를 보여 준다) */
export function authErrorI18nKey(code: string | undefined): string {
  const c = (code ?? '').toLowerCase();
  if (!c) return 'authErrGeneric';
  if (c.includes('invalid-email') || c.includes('missing-email')) return 'authErrInvalidEmail';
  if (c.includes('email-already-in-use')) return 'authErrEmailInUse';
  if (c.includes('weak-password')) return 'authErrWeakPassword';
  if (c.includes('user-not-found')) return 'authErrUserNotFound';
  if (c.includes('wrong-password') || c.includes('invalid-credential') || c.includes('invalid-login-credentials')) {
    return 'authErrWrongPassword';
  }
  if (c.includes('popup-closed') || c.includes('cancelled-popup') || c.includes('user-cancelled')) return 'authErrPopup';
  if (c.includes('network-request-failed') || c.includes('offline')) return 'authErrNetwork';
  if (c.includes('too-many-requests')) return 'authErrTooMany';
  if (c.includes('operation-not-allowed') || c.includes('configuration-not-found') || c.includes('unauthorized-domain')) {
    return 'authErrOperationNotAllowed';
  }
  return 'authErrGeneric';
}

/* ------------------------------------------------------------------ *
 * 인증 상태 저장소
 * ------------------------------------------------------------------ */

let snapshot: AuthSnapshot = { ready: false, status: 'idle', user: null, lastCode: '' };
const listeners = new Set<(s: AuthSnapshot) => void>();
let subscribed = false;
let initPromise: Promise<AuthSnapshot> | null = null;
let flowDepth = 0;
let firstDone = false;
let resolveFirst: (() => void) | null = null;

function emit(patch: Partial<AuthSnapshot>): void {
  snapshot = { ...snapshot, ...patch };
  if (snapshot.ready && !firstDone) {
    firstDone = true;
    const r = resolveFirst;
    resolveFirst = null;
    if (r) r();
  }
  for (const fn of listeners) {
    try {
      fn(snapshot);
    } catch {
      /* ignore */
    }
  }
}

function providerOf(user: User): AuthUser['provider'] {
  const id = user.providerData.find((p) => p.providerId === 'google.com' || p.providerId === 'password')?.providerId;
  if (id === 'google.com') return 'google';
  if (id === 'password') return 'password';
  return 'unknown';
}

/**
 * PR #20 — 관리자 이중 판별의 두 번째 조건: Firestore `user_profile/{uid}.roles` 에 `'admin'` 포함.
 * 규칙상 본인 문서만 읽을 수 있다(`allow read: if isSelf()`). 조회 실패·타임아웃·문서 누락·roles 누락은 모두 false.
 */
async function hasAdminProfileRole(c: FirebaseCtx, uid: string): Promise<boolean> {
  let timer: number | undefined;
  try {
    const F = c.fsMod;
    const read = Promise.resolve(F.getDoc(F.doc(c.db, USER_PROFILE_COLLECTION, uid)));
    read.catch(() => {
      /* 타임아웃 뒤 늦게 도착하는 거부도 조용히 소비 — 콘솔 에러 0 */
    });
    const snap = await Promise.race([
      read,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(makeErr('admin-profile-timeout')), ADMIN_PROFILE_TIMEOUT_MS);
      }),
    ]);
    const data = snap && typeof snap.data === 'function' ? (snap.data() as Record<string, unknown> | null) : null;
    const roles = data && Array.isArray(data.roles) ? data.roles : [];
    return roles.some((role) => String(role) === 'admin');
  } catch {
    return false;
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

/**
 * PR #20 — 관리자 이중 판별:
 *  ① Firebase ID 토큰 Custom Claim `admin === true` (그리고 `email_verified === true`)
 *  ② Firestore `user_profile/{uid}.roles` 배열에 `'admin'` 포함
 * 두 조건을 모두 만족할 때만 `isAdmin = true`. 비로그인·일반 사용자·프로필 조회 실패/누락 시 false.
 */
async function hydrate(c: FirebaseCtx, user: User): Promise<AuthUser> {
  let isAdmin = false;
  try {
    const token = await user.getIdTokenResult();
    const claims = (token && token.claims) || {};
    const claimAdmin = claims.admin === true;
    const emailVerified = user.emailVerified === true && claims.email_verified !== false;
    if (claimAdmin && emailVerified && user.uid) {
      isAdmin = await hasAdminProfileRole(c, user.uid);
    }
  } catch {
    isAdmin = false;
  }
  return {
    uid: user.uid,
    email: user.email ?? '',
    displayName: user.displayName ?? '',
    photoURL: user.photoURL ?? '',
    provider: providerOf(user),
    isAdmin,
  };
}

/** 실제 SDK 세션을 기준으로 상태를 확정한다 — 미인증 이메일 계정은 세션을 남기지 않는다. */
async function acceptUser(c: FirebaseCtx, user: User | null): Promise<void> {
  if (user && providerOf(user) === 'password' && !user.emailVerified) {
    try {
      await c.authMod.signOut(c.auth);
    } catch {
      /* ignore */
    }
    emit({ ready: true, status: 'signed_out', user: null });
    return;
  }
  if (!user) {
    emit({ ready: true, status: 'signed_out', user: null });
    return;
  }
  const u = await hydrate(c, user);
  emit({ ready: true, status: 'signed_in', user: u });
}

function ensureSubscribed(c: FirebaseCtx): void {
  if (subscribed) return;
  subscribed = true;
  c.authMod.onAuthStateChanged(c.auth, (user) => {
    if (flowDepth > 0) return; // 진행 중인 흐름이 끝날 때 runFlow 가 settle 로 확정한다
    void acceptUser(c, user);
  });
}

/** 로그인 상태 구독 + 세션 복원 + Google 리디렉트 복귀 처리. 실패해도 reject 하지 않는다. */
export function initAuth(): Promise<AuthSnapshot> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    emit({ status: 'initializing' });
    try {
      const c = await getCtx();
      ensureSubscribed(c);
      try {
        const res = await c.authMod.getRedirectResult(c.auth);
        if (res && res.user) await acceptUser(c, res.user);
      } catch (e) {
        emit({ lastCode: codeOf(e) });
      }
      if (!firstDone) {
        await new Promise<void>((resolve) => {
          resolveFirst = resolve;
          window.setTimeout(resolve, 2000);
        });
      }
      if (!firstDone) {
        // 2초 안에 이벤트가 오지 않으면 현재 세션 기준으로 확정
        await acceptUser(c, c.auth.currentUser);
      }
    } catch (e) {
      emit({ ready: true, status: 'error', lastCode: codeOf(e) });
    }
    return snapshot;
  })();
  return initPromise;
}

export function getAuthSnapshot(): AuthSnapshot {
  return snapshot;
}

export function onAuthChange(cb: (s: AuthSnapshot) => void): () => void {
  listeners.add(cb);
  if (snapshot.status !== 'idle') {
    try {
      cb(snapshot);
    } catch {
      /* ignore */
    }
  }
  return () => {
    listeners.delete(cb);
  };
}

async function settle(c: FirebaseCtx): Promise<void> {
  await acceptUser(c, c.auth.currentUser);
}

async function runFlow(fn: (c: FirebaseCtx) => Promise<AuthActionResult>): Promise<AuthActionResult> {
  flowDepth++;
  emit({ status: 'working' });
  let result: AuthActionResult;
  try {
    const c = await getCtx();
    ensureSubscribed(c);
    result = await fn(c);
  } catch (e) {
    result = { ok: false, status: 'error', code: codeOf(e) };
  }
  flowDepth--;
  if (result.ok) {
    try {
      if (ctx) await settle(ctx);
    } catch {
      /* ignore */
    }
  }
  if (!result.ok || result.status === 'redirecting') {
    emit({ status: snapshot.user ? 'signed_in' : 'signed_out', lastCode: result.code ?? '' });
  }
  return result;
}

/* ------------------------------------------------------------------ *
 * Auth 동작
 * ------------------------------------------------------------------ */

/** Chrome 에서 팝업이 accounts.google.com 으로 넘어가면 SDK 가 닫힘을 감지하지 못하는 문제를 막는 가드 */
function signInWithPopupGuarded(authMod: AuthModule, auth: Auth, provider: AuthProvider): Promise<UserCredential> {
  return new Promise((resolve, reject) => {
    let done = false;
    let focusTimer: number | null = null;
    let maxTimer: number | null = null;
    const cleanup = (): void => {
      try {
        window.removeEventListener('focus', onFocus);
      } catch {
        /* ignore */
      }
      if (focusTimer !== null) {
        window.clearTimeout(focusTimer);
        focusTimer = null;
      }
      if (maxTimer !== null) {
        window.clearTimeout(maxTimer);
        maxTimer = null;
      }
    };
    const settleP = (fn: (v: never) => void, val: unknown): void => {
      if (done) return;
      done = true;
      cleanup();
      fn(val as never);
    };
    function onFocus(): void {
      if (done) return;
      if (focusTimer !== null) window.clearTimeout(focusTimer);
      focusTimer = window.setTimeout(() => {
        if (!done) settleP(reject, makeErr('auth/popup-closed-by-user'));
      }, 4000);
    }
    maxTimer = window.setTimeout(() => settleP(reject, makeErr('auth/popup-timeout')), 150000);
    try {
      window.addEventListener('focus', onFocus);
    } catch {
      /* ignore */
    }
    authMod.signInWithPopup(auth, provider).then(
      (r) => settleP(resolve as (v: never) => void, r),
      (e) => settleP(reject as (v: never) => void, e)
    );
  });
}

export function signInWithGoogle(): Promise<AuthActionResult> {
  return runFlow(async (c) => {
    const provider = new c.authMod.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    let cred: UserCredential | null = null;
    try {
      cred = await signInWithPopupGuarded(c.authMod, c.auth, provider);
    } catch (e) {
      const code = codeOf(e);
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        try {
          await c.authMod.signInWithRedirect(c.auth, provider);
          return { ok: true, status: 'redirecting' };
        } catch (e2) {
          return { ok: false, status: 'error', code: codeOf(e2) };
        }
      }
      if (
        code.includes('popup-closed-by-user') ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/user-cancelled' ||
        code === 'auth/popup-timeout'
      ) {
        return { ok: false, status: 'cancelled', code: 'auth/popup-closed-by-user' };
      }
      return { ok: false, status: 'error', code };
    }
    const user = cred.user ?? c.auth.currentUser;
    if (!user) return { ok: false, status: 'error', code: 'auth/signin-failed' };
    return { ok: true, status: 'signed_in', email: user.email ?? '' };
  });
}

export function signUpWithEmail(email: string, password: string): Promise<AuthActionResult> {
  return runFlow(async (c) => {
    const cred = await c.authMod.createUserWithEmailAndPassword(c.auth, email, password);
    const user = cred.user ?? c.auth.currentUser;
    if (!user) return { ok: false, status: 'error', code: 'auth/signup-failed' };
    let mailFailed = false;
    let mailCode = '';
    try {
      await c.authMod.sendEmailVerification(user);
    } catch (e) {
      mailFailed = true;
      mailCode = codeOf(e);
    }
    try {
      await c.authMod.signOut(c.auth);
    } catch {
      /* ignore */
    }
    if (mailFailed) return { ok: false, status: 'mail_failed', code: mailCode, email, needVerify: true };
    return { ok: true, status: 'signed_up', email, needVerify: true };
  });
}

export function signInWithEmail(email: string, password: string): Promise<AuthActionResult> {
  return runFlow(async (c) => {
    const cred = await c.authMod.signInWithEmailAndPassword(c.auth, email, password);
    const user = cred.user ?? c.auth.currentUser;
    if (!user) return { ok: false, status: 'error', code: 'auth/signin-failed' };
    if (!user.emailVerified) {
      try {
        await c.authMod.signOut(c.auth);
      } catch {
        /* ignore */
      }
      return { ok: false, status: 'unverified', code: 'auth/email-not-verified', email, needVerify: true };
    }
    return { ok: true, status: 'signed_in', email: user.email ?? email };
  });
}

export function resendVerification(email: string, password: string): Promise<AuthActionResult> {
  return runFlow(async (c) => {
    const cred = await c.authMod.signInWithEmailAndPassword(c.auth, email, password);
    const user = cred.user ?? c.auth.currentUser;
    if (!user) return { ok: false, status: 'error', code: 'auth/signin-failed' };
    if (user.emailVerified) return { ok: true, status: 'signed_in', email: user.email ?? email };
    await c.authMod.sendEmailVerification(user);
    try {
      await c.authMod.signOut(c.auth);
    } catch {
      /* ignore */
    }
    return { ok: true, status: 'resent', email, needVerify: true };
  });
}

export async function sendPasswordReset(email: string): Promise<AuthActionResult> {
  try {
    const c = await getCtx();
    await c.authMod.sendPasswordResetEmail(c.auth, email);
    return { ok: true, status: 'reset_sent', email };
  } catch (e) {
    return { ok: false, status: 'error', code: codeOf(e) };
  }
}

export function signOutUser(): Promise<AuthActionResult> {
  return runFlow(async (c) => {
    await c.authMod.signOut(c.auth);
    return { ok: true, status: 'signed_out' };
  });
}

/* ------------------------------------------------------------------ *
 * Firestore `tracks` 조회 (HQ PR #52 규칙 정본 · 실패 시 로컬 샘플 폴백)
 * ------------------------------------------------------------------ */

export interface TracksFetchResult {
  status: 'ok' | 'empty' | 'unavailable' | 'timeout' | 'error';
  tracks: Track[];
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function num(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return undefined;
}

function millis(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v < 1e12 ? v * 1000 : v;
  if (v && typeof v === 'object') {
    const o = v as { seconds?: number; toMillis?: () => number };
    if (typeof o.toMillis === 'function') {
      try {
        return o.toMillis();
      } catch {
        /* ignore */
      }
    }
    if (typeof o.seconds === 'number') return o.seconds * 1000;
  }
  return undefined;
}

/** `storagePaths` 문서 필드 → 검증된 경로 묶음 (없으면 undefined) */
export function normalizeStoragePaths(v: unknown): TrackStoragePaths | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const out: TrackStoragePaths = {};
  if (str(o.media)) out.media = str(o.media);
  if (str(o.jacket)) out.jacket = str(o.jacket);
  if (str(o.lrc)) out.lrc = str(o.lrc);
  return out.media || out.jacket || out.lrc ? out : undefined;
}

/**
 * P0-② — 트랙 미디어 버전 값: `revision` 우선(`r1` · `r2` …), 없으면 `updatedAt`(ms), 둘 다 없으면 ''.
 * 같은 Storage 경로에 파일을 덮어써도 브라우저의 1년 HTTP 캐시를 안전하게 우회하기 위한 쿼리 값이다.
 */
export function trackMediaVersion(track: { revision?: number; updatedAt?: number } | null | undefined): string {
  if (!track) return '';
  if (typeof track.revision === 'number' && Number.isInteger(track.revision) && track.revision >= 1) return `r${track.revision}`;
  if (typeof track.updatedAt === 'number' && Number.isFinite(track.updatedAt) && track.updatedAt > 0) return String(track.updatedAt);
  return '';
}

/**
 * P0-② — URL 에 버전 쿼리(`v=...`)를 붙인다. 이미 쿼리가 있으면 `&`, 없으면 `?`(기존 쿼리 보존 · 기존 `v=` 는 새 값으로 교체).
 * 로컬 상대 경로(샘플 트랙) · 빈 URL · 빈 버전 값은 원본 URL 을 그대로 돌려준다.
 */
export function appendMediaVersion(url: string, version: string | number | null | undefined): string {
  if (!url) return url;
  if (!/^https?:\/\//i.test(url)) return url;
  const v = version === null || version === undefined ? '' : String(version);
  if (!v) return url;
  const encoded = encodeURIComponent(v);
  if (/([?&])v=[^&#]*/.test(url)) return url.replace(/([?&])v=[^&#]*/, `$1v=${encoded}`);
  return `${url}${url.includes('?') ? '&' : '?'}v=${encoded}`;
}

/** Storage 객체 경로 → 토큰 없는 공개 다운로드 주소(Storage 보안 규칙을 그대로 따른다)
 *  P0-② — 선택 `version` 을 넘기면 `&v=...` 버전 쿼리를 붙인다. */
export function firebaseStorageUrl(path: string, version?: string | number | null): string {
  if (!path) return '';
  const base = (
    'https://firebasestorage.googleapis.com/v0/b/' +
    FIREBASE_CONFIG.storageBucket +
    '/o/' +
    encodeURIComponent(path) +
    '?alt=media'
  );
  return appendMediaVersion(base, version);
}

/**
 * Firestore `tracks/{docId}` 문서 → Track (HQ PR #52 규칙 정본).
 * 필수: authorUid · title(1~120) · visibility('public'|'private') · mediaType('audio'|'video') · createdAt
 * 선택: memo(≤2,000) · durationSec(0~86400) · artist · album · audioUrl · videoUrl · jacketUrl · lrc · lrcUrl · storagePaths · isDark · verseKey · verseRef · pack · originalFileName(PR #15)
 * 규칙 정본과 다른 문서(visibility 없음 · 미디어 URL/경로 없음)는 Track 으로 만들지 않는다.
 */
export function docToTrack(id: string, d: Record<string, unknown>): Track | null {
  const visibilityRaw = d.visibility;
  if (visibilityRaw !== 'public' && visibilityRaw !== 'private') return null;
  const visibility: TrackVisibility = visibilityRaw;
  const mediaType: MediaType = d.mediaType === 'video' ? 'video' : 'audio';
  const audioUrl = str(d.audioUrl);
  const videoUrl = str(d.videoUrl);
  const storagePaths = normalizeStoragePaths(d.storagePaths);
  const hasMedia = !!(audioUrl || videoUrl || storagePaths?.media);
  if (!hasMedia) return null;

  /* P0-② — 곡별 revision · updatedAt (HQ updateTrackMeta 가 갱신) */
  const revision = typeof d.revision === 'number' && Number.isInteger(d.revision) && d.revision >= 1 ? d.revision : undefined;
  const updatedAt = millis(d.updatedAt) || undefined;
  /* P0-② — 같은 Storage 경로에 덮어써도 1년 HTTP 캐시를 우회하도록 모든 미디어 URL 에 버전 쿼리 부착 */
  const version = trackMediaVersion({ revision, updatedAt });
  const audioUrlV = appendMediaVersion(audioUrl, version);
  const videoUrlV = appendMediaVersion(videoUrl, version);
  // 영상 트랙도 자켓 모드에서 <audio> 로 이어 들을 수 있게 같은 주소를 audioSrc 로도 쓴다.
  const primary = mediaType === 'video' ? videoUrlV || audioUrlV : audioUrlV || videoUrlV;
  const lrcText = str(d.lrc) || undefined;
  return {
    id: `fs-${id}`,
    docId: id,
    title: str(d.title).slice(0, 120) || 'Untitled',
    artist: str(d.artist),
    album: str(d.album) || undefined,
    audioSrc: primary,
    jacketSrc: appendMediaVersion(str(d.jacketUrl), version),
    videoSrc: mediaType === 'video' ? videoUrlV || undefined : videoUrlV || undefined,
    lrcText,
    lrcUrl: lrcText ? undefined : appendMediaVersion(str(d.lrcUrl), version) || undefined,
    /* PR #24 — 가사 유무 명시(선택 필드) */
    hasLyrics: typeof d.hasLyrics === 'boolean' ? d.hasLyrics : undefined,
    durationSec: num(d.durationSec),
    source: 'firestore',
    createdAt: millis(d.createdAt),
    authorUid: str(d.authorUid) || undefined,
    visibility,
    mediaType,
    memo: str(d.memo) || undefined,
    isDark: typeof d.isDark === 'boolean' ? d.isDark : undefined,
    /* PR #15 — 성구 메타(선택) */
    verseKey: str(d.verseKey) || undefined,
    verseRef: str(d.verseRef) || undefined,
    pack: str(d.pack) || undefined,
    originalFileName: str(d.originalFileName) || undefined,
    storagePaths,
    /* PR #23 — 곡별 revision · updatedAt (HQ updateTrackMeta 가 갱신) */
    revision,
    updatedAt,
  };
}

function collectDocs(docs: QueryDocumentSnapshot<DocumentData>[], out: Map<string, Track>): void {
  for (const docSnap of docs) {
    const track = docToTrack(docSnap.id, docSnap.data() as Record<string, unknown>);
    if (track) out.set(docSnap.id, track);
  }
}

/**
 * Firestore `tracks` 조회 — HQ PR #52 복합 인덱스 2종을 그대로 쓴다.
 *  · 공개 : where('visibility','==','public') + orderBy('createdAt','desc')   (인덱스 1)
 *  · 내 곡 : where('authorUid','==',uid)  + orderBy('createdAt','desc')       (인덱스 2 · 로그인 시)
 * 규칙 오류 · 오프라인 · 타임아웃이면 status != 'ok' 로 조용히 돌려주고 App 이 샘플 트랙으로 폴백한다.
 */
export async function fetchTracksFromFirestore(uid: string | null = null, timeoutMs = FIRESTORE_TIMEOUT_MS): Promise<TracksFetchResult> {
  let timer: number | undefined;
  const work = (async (): Promise<Track[]> => {
    const c = await getCtx();
    const F = c.fsMod;
    const merged = new Map<string, Track>();
    const publicQuery = F.query(
      F.collection(c.db, TRACKS_COLLECTION),
      F.where('visibility', '==', 'public'),
      F.orderBy('createdAt', 'desc'),
      F.limit(TRACKS_QUERY_LIMIT)
    );
    const publicSnap = await F.getDocs(publicQuery);
    collectDocs(publicSnap.docs, merged);
    if (uid) {
      const ownQuery = F.query(
        F.collection(c.db, TRACKS_COLLECTION),
        F.where('authorUid', '==', uid),
        F.orderBy('createdAt', 'desc'),
        F.limit(TRACKS_QUERY_LIMIT)
      );
      const ownSnap = await F.getDocs(ownQuery);
      collectDocs(ownSnap.docs, merged);
    }
    const tracks = Array.from(merged.values());
    tracks.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
    return tracks;
  })();
  work.catch(() => {
    /* 타임아웃 뒤 늦게 도착하는 거부도 조용히 소비 — 콘솔 에러 0 */
  });
  try {
    const tracks = await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(makeErr('timeout')), timeoutMs);
      }),
    ]);
    return { status: tracks.length ? 'ok' : 'empty', tracks };
  } catch (e) {
    const code = codeOf(e).toLowerCase();
    if (code === 'timeout') return { status: 'timeout', tracks: [] };
    if (code.includes('permission-denied') || code.includes('unauthenticated') || code.includes('unavailable') || code.includes('offline')) {
      return { status: 'unavailable', tracks: [] };
    }
    return { status: 'error', tracks: [] };
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}
