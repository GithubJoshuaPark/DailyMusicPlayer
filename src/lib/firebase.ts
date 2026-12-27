/**
 * Daily Music Player — Firebase `joshua-24f46` 연동 (공용 공개 웹 클라이언트 설정 · 비밀값 없음)
 *
 *  Step 1-B 범위
 *   - Auth : Google 로그인(팝업 → 차단·미지원 시 리디렉트 폴백 · 즉시 로그인 완료) ·
 *            이메일/비밀번호 가입(인증 메일 발송 후 로그아웃) · 로그인(인증 완료 계정만) ·
 *            인증 메일 재전송 · 비밀번호 재설정 메일 · 로그아웃 · 세션 복원(onAuthStateChanged)
 *   - Firestore `tracks` 조회 준비 : `fetchTracksFromFirestore()` — 규칙 배포 전이거나 네트워크가 없으면
 *            조용히 실패하고 App 은 로컬 샘플 트랙으로 완벽 폴백한다(콘솔 에러 없음).
 *   - 업로드 · 메모 · 댓글 쓰기는 Step 2 에서 연동한다.
 *
 *  SDK 는 `firebase` npm 패키지를 동적 import 하므로 첫 화면 번들에 포함되지 않는다(로그인/트랙 조회 시점에만 로드).
 */

import type { Auth, AuthProvider, User, UserCredential } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import type { AuthActionResult, AuthSnapshot, AuthUser, Track } from '../types/dmp';

export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyDdO7K7GsU9Z9BIJSgePHC6cvtFaqonKEs',
  authDomain: 'joshua-24f46.firebaseapp.com',
  projectId: 'joshua-24f46',
  storageBucket: 'joshua-24f46.firebasestorage.app',
  messagingSenderId: '149798099677',
  appId: '1:149798099677:web:46bf3e9cf7bcf01778d934',
} as const;

export const TRACKS_COLLECTION = 'tracks';
export const FIRESTORE_TIMEOUT_MS = 3500;

type AuthModule = typeof import('firebase/auth');
type FsModule = typeof import('firebase/firestore');

interface FirebaseCtx {
  authMod: AuthModule;
  fsMod: FsModule;
  auth: Auth;
  db: Firestore;
}

let ctxPromise: Promise<FirebaseCtx> | null = null;
let ctx: FirebaseCtx | null = null;

async function getCtx(): Promise<FirebaseCtx> {
  if (ctxPromise) return ctxPromise;
  ctxPromise = (async () => {
    const [appMod, authMod, fsMod] = await Promise.all([
      import('firebase/app'),
      import('firebase/auth'),
      import('firebase/firestore'),
    ]);
    const app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp({ ...FIREBASE_CONFIG });
    const c: FirebaseCtx = { authMod, fsMod, auth: authMod.getAuth(app), db: fsMod.getFirestore(app) };
    ctx = c;
    return c;
  })().catch((e) => {
    ctxPromise = null;
    throw e;
  });
  return ctxPromise;
}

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

async function hydrate(user: User): Promise<AuthUser> {
  let isAdmin = false;
  try {
    const token = await user.getIdTokenResult();
    isAdmin = token.claims.admin === true;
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
  const u = await hydrate(user);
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
 * Firestore `tracks` 조회 (Step 1: 읽기 준비 · 실패 시 로컬 샘플 폴백)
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

/**
 * Firestore `tracks/{docId}` 문서 → Track.
 * 문서 필드(약속): title · artist · album? · audioUrl(필수) · jacketUrl? · videoUrl? ·
 *                  lrc?(문자열) | lrcUrl? · durationSec? · isPublished?(기본 true) · createdAt?
 */
export function docToTrack(id: string, d: Record<string, unknown>): Track | null {
  if (d.isPublished === false) return null;
  const audioSrc = str(d.audioUrl) || str(d.mp3Url) || str(d.audioSrc);
  if (!audioSrc) return null;
  return {
    id: `fs-${id}`,
    title: str(d.title) || 'Untitled',
    artist: str(d.artist),
    album: str(d.album) || undefined,
    audioSrc,
    jacketSrc: str(d.jacketUrl) || str(d.jacketSrc) || str(d.coverUrl),
    videoSrc: str(d.videoUrl) || str(d.mp4Url) || undefined,
    lrcText: str(d.lrc) || str(d.lrcText) || undefined,
    lrcUrl: str(d.lrcUrl) || undefined,
    durationSec: num(d.durationSec) ?? num(d.duration),
    source: 'firestore',
    createdAt: millis(d.createdAt),
  };
}

export async function fetchTracksFromFirestore(timeoutMs = FIRESTORE_TIMEOUT_MS): Promise<TracksFetchResult> {
  let timer: number | undefined;
  const work = (async (): Promise<Track[]> => {
    const c = await getCtx();
    const snap = await c.fsMod.getDocs(c.fsMod.collection(c.db, TRACKS_COLLECTION));
    const tracks: Track[] = [];
    snap.forEach((docSnap) => {
      const t = docToTrack(docSnap.id, docSnap.data() as Record<string, unknown>);
      if (t) tracks.push(t);
    });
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
