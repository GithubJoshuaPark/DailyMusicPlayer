import type { AuthUser } from '../types/dmp';
import type { Translate } from '../hooks/useI18n';
import { Icon } from './Icons';

interface HeaderProps {
  t: Translate;
  isDark: boolean;
  user: AuthUser | null;
  onToggleTheme: () => void;
  onOpenAuth: () => void;
  onOpenMore: () => void;
}

export function Header({ t, isDark, user, onToggleTheme, onOpenAuth, onOpenMore }: HeaderProps) {
  const initial = (user?.displayName || user?.email || '?').trim().charAt(0).toUpperCase();
  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <Icon name="music" size={17} />
        </span>
        <span className="brand-text">
          <span className="brand-name">Daily Music</span>
          <span className="brand-sub">{t('tagline')}</span>
        </span>
      </div>
      <div className="topbar-actions">
        <button type="button" className="icon-btn" data-testid="theme-btn" aria-label={t('headerThemeAria')} title={t('headerThemeAria')} onClick={onToggleTheme}>
          <span aria-hidden="true">{isDark ? '☀️' : '🌙'}</span>
        </button>
        <button
          type="button"
          className={`login-chip${user ? ' signed-in' : ''}`}
          data-testid="login-btn"
          aria-label={t('headerLoginAria')}
          title={user ? user.email : t('headerLogin')}
          onClick={onOpenAuth}
        >
          {user ? (
            user.photoURL ? (
              <img className="avatar-img" src={user.photoURL} alt="" referrerPolicy="no-referrer" />
            ) : (
              <span className="avatar-initial" aria-hidden="true">
                {initial}
              </span>
            )
          ) : (
            <>
              <Icon name="user" size={15} />
              <span className="login-chip-label">{t('headerLogin')}</span>
            </>
          )}
        </button>
        <button type="button" className="icon-btn" data-testid="more-btn" aria-label={t('headerMoreAria')} title={t('headerMoreAria')} onClick={onOpenMore}>
          <Icon name="more" size={20} />
        </button>
      </div>
    </header>
  );
}
