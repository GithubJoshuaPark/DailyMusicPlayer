import { useEffect, useState } from 'react';
import type { AuthActionResult, AuthSnapshot } from '../types/dmp';
import {
  getAuthSnapshot,
  initAuth,
  onAuthChange,
  resendVerification,
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
  signOutUser,
  signUpWithEmail,
} from '../lib/firebase';

/** useAuth — Firebase Auth 상태 구독 + 로그인 동작 묶음 */
export interface UseAuthResult extends AuthSnapshot {
  busy: boolean;
  google: () => Promise<AuthActionResult>;
  emailSignIn: (email: string, password: string) => Promise<AuthActionResult>;
  emailSignUp: (email: string, password: string) => Promise<AuthActionResult>;
  resend: (email: string, password: string) => Promise<AuthActionResult>;
  resetPassword: (email: string) => Promise<AuthActionResult>;
  signOut: () => Promise<AuthActionResult>;
}

export function useAuth(): UseAuthResult {
  const [snap, setSnap] = useState<AuthSnapshot>(() => getAuthSnapshot());

  useEffect(() => {
    const off = onAuthChange(setSnap);
    void initAuth().then((s) => setSnap(s));
    return off;
  }, []);

  return {
    ...snap,
    busy: snap.status === 'working',
    google: signInWithGoogle,
    emailSignIn: signInWithEmail,
    emailSignUp: signUpWithEmail,
    resend: resendVerification,
    resetPassword: sendPasswordReset,
    signOut: signOutUser,
  };
}
