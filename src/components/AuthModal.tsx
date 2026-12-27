import { useEffect, useState } from 'react';
import type { UseAuthResult } from '../hooks/useAuth';
import { authErrorI18nKey } from '../lib/firebase';
import type { Translate } from '../hooks/useI18n';
import { GoogleMark, Icon } from './Icons';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  auth: UseAuthResult;
  t: Translate;
  onToast: (text: string, tone?: 'info' | 'success' | 'warn') => void;
}

type NoticeTone = 'info' | 'success' | 'error' | 'warn';

function errText(code: string | undefined, t: Translate): string {
  return t(authErrorI18nKey(code));
}

export function AuthModal({ open, onClose, auth, t, onToast }: AuthModalProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [notice, setNotice] = useState<{ tone: NoticeTone; text: string; code?: string } | null>(null);
  const [needVerify, setNeedVerify] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (auth.user) {
      setNotice(null);
      setNeedVerify(false);
      setPassword('');
    }
  }, [auth.user]);

  const validInput = (): boolean => {
    if (!email.trim() || !password) {
      setNotice({ tone: 'error', text: t('authRequiredFields') });
      return false;
    }
    return true;
  };

  const handleGoogle = async (): Promise<void> => {
    setNotice(null);
    const r = await auth.google();
    if (r.ok && r.status === 'signed_in') {
      onToast(t('authSignedInToast'), 'success');
      onClose();
      return;
    }
    if (r.ok && r.status === 'redirecting') return;
    setNotice({ tone: 'error', text: r.status === 'cancelled' ? t('authErrPopup') : errText(r.code, t), code: r.code });
  };

  const handleSignIn = async (): Promise<void> => {
    setNotice(null);
    if (!validInput()) return;
    const r = await auth.emailSignIn(email.trim(), password);
    if (r.ok) {
      onToast(t('authSignedInToast'), 'success');
      onClose();
      return;
    }
    if (r.status === 'unverified') {
      setNeedVerify(true);
      setNotice({ tone: 'warn', text: t('authUnverified') });
      return;
    }
    setNeedVerify(false);
    setNotice({ tone: 'error', text: errText(r.code, t), code: r.code });
  };

  const handleSignUp = async (): Promise<void> => {
    setNotice(null);
    if (!validInput()) return;
    const r = await auth.emailSignUp(email.trim(), password);
    if (r.ok) {
      setNeedVerify(true);
      setNotice({ tone: 'success', text: t('authSignedUp') });
      return;
    }
    setNotice({ tone: 'error', text: errText(r.code, t), code: r.code });
  };

  const handleResend = async (): Promise<void> => {
    if (!validInput()) return;
    const r = await auth.resend(email.trim(), password);
    if (r.ok && r.status === 'signed_in') {
      onToast(t('authSignedInToast'), 'success');
      onClose();
      return;
    }
    if (r.ok) {
      setNeedVerify(true);
      setNotice({ tone: 'success', text: t('authResent') });
      return;
    }
    setNotice({ tone: 'error', text: errText(r.code, t), code: r.code });
  };

  const handleReset = async (): Promise<void> => {
    if (!email.trim()) {
      setNotice({ tone: 'error', text: t('authErrInvalidEmail') });
      return;
    }
    const r = await auth.resetPassword(email.trim());
    setNotice(r.ok ? { tone: 'success', text: t('authResetSent') } : { tone: 'error', text: errText(r.code, t), code: r.code });
  };

  const handleSignOut = async (): Promise<void> => {
    await auth.signOut();
    onToast(t('authSignedOutToast'), 'info');
    onClose();
  };

  const user = auth.user;
  const providerText = user ? (user.provider === 'google' ? 'Google' : user.provider === 'password' ? t('authEmail') : '') : '';
  const initial = (user?.displayName || user?.email || '?').trim().charAt(0).toUpperCase();

  return (
    <div
      className={`modal-backdrop${open ? ' open' : ''}`}
      aria-hidden={open ? undefined : true}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal glass-strong" role="dialog" aria-modal="true" aria-label={user ? t('authAccountTitle') : t('authTitle')} data-testid="auth-modal">
        <div className="modal-head">
          <h2 className="modal-title">{user ? t('authAccountTitle') : t('authTitle')}</h2>
          <button type="button" className="icon-btn subtle" data-testid="auth-close" aria-label={t('authClose')} onClick={onClose}>
            <Icon name="close" size={18} />
          </button>
        </div>

        {user ? (
          <div className="account-view" data-testid="account-view">
            <div className="account-card">
              {user.photoURL ? (
                <img className="account-avatar-img" src={user.photoURL} alt="" referrerPolicy="no-referrer" />
              ) : (
                <span className="account-avatar" aria-hidden="true">
                  {initial}
                </span>
              )}
              <div className="account-text">
                <span className="account-name">{user.displayName || user.email || user.uid}</span>
                {user.displayName && user.email && <span className="account-email">{user.email}</span>}
                <span className="account-meta">
                  {providerText}
                  {user.isAdmin ? ' · Admin' : ''}
                </span>
              </div>
            </div>
            <button type="button" className="auth-btn ghost danger" data-testid="auth-signout" disabled={auth.busy} onClick={handleSignOut}>
              <Icon name="logout" size={17} />
              <span>{t('authSignOut')}</span>
            </button>
          </div>
        ) : (
          <>
            <p className="modal-sub">{t('authSubtitle')}</p>

            <button type="button" className="auth-btn google" data-testid="auth-google" disabled={auth.busy} onClick={handleGoogle}>
              <GoogleMark size={18} />
              <span>{t('authGoogle')}</span>
            </button>

            <div className="auth-or">
              <span>{t('authOr')}</span>
            </div>

            <form
              className="auth-form"
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                void handleSignIn();
              }}
            >
              <label className="auth-field">
                <span className="auth-label">{t('authEmail')}</span>
                <input
                  className="auth-input"
                  data-testid="auth-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  inputMode="email"
                  placeholder="you@example.com"
                  disabled={auth.busy}
                />
              </label>
              <label className="auth-field">
                <span className="auth-label">{t('authPassword')}</span>
                <input
                  className="auth-input"
                  data-testid="auth-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  placeholder="••••••"
                  disabled={auth.busy}
                />
              </label>

              {notice && (
                <p className={`auth-notice is-${notice.tone}`} role="status" data-testid="auth-notice" data-tone={notice.tone} data-code={notice.code ?? ''}>
                  {notice.text}
                </p>
              )}

              <div className="auth-actions">
                <button type="submit" className="auth-btn primary" data-testid="auth-signin" disabled={auth.busy}>
                  {auth.busy ? t('authWorking') : t('authSignIn')}
                </button>
                <button type="button" className="auth-btn ghost" data-testid="auth-signup" disabled={auth.busy} onClick={handleSignUp}>
                  {t('authSignUp')}
                </button>
              </div>

              <div className="auth-links">
                {needVerify && (
                  <button type="button" className="auth-link" data-testid="auth-resend" disabled={auth.busy} onClick={handleResend}>
                    {t('authResend')}
                  </button>
                )}
                <button type="button" className="auth-link" data-testid="auth-reset" disabled={auth.busy} onClick={handleReset}>
                  {t('authReset')}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
