import type { AuthUser, UiLang } from '../types/dmp';
import type { Translate } from '../hooks/useI18n';
import { fontDisplayName, type FontOption } from '../hooks/useFontSelect';
import { BottomSheet } from './BottomSheet';
import { Icon } from './Icons';

const LANG_LABEL: Record<UiLang, string> = { ko: '한', en: 'En', ja: '日' };
const LANG_ARIA: Record<UiLang, string> = { ko: '한국어', en: 'English', ja: '日本語' };

interface MoreSheetProps {
  open: boolean;
  onClose: () => void;
  t: Translate;
  lang: UiLang;
  langs: UiLang[];
  onLang: (lang: UiLang) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  /** PR #12 — 자켓 테마 자동 전환(기본 ON) */
  autoMatchJacketTheme: boolean;
  onToggleAutoJacketTheme: () => void;
  fontSizeLabel: string;
  fontSizeDelta: number;
  onCycleFontSize: () => void;
  currentFont: FontOption;
  onOpenFontPicker: () => void;
  user: AuthUser | null;
  onOpenAuth: () => void;
  trackSource: 'sample' | 'firestore' | 'offline';
  appVersion: string;
  /** 공유하기 — 현재 곡이 공개 Firestore 곡이면 '현재 곡 공유하기', 아니면 '앱 공유하기' */
  canShareTrack: boolean;
  onShare: () => void;
  onClearCache: () => void;
}

export function MoreSheet(props: MoreSheetProps) {
  const { open, onClose, t, lang, langs, onLang, isDark, onToggleTheme, autoMatchJacketTheme, onToggleAutoJacketTheme, fontSizeLabel, fontSizeDelta, onCycleFontSize, currentFont, onOpenFontPicker, user, onOpenAuth, trackSource, appVersion, canShareTrack, onShare, onClearCache } = props;
  const shareLabel = canShareTrack ? t('menuShareTrack') : t('menuShareApp');

  return (
    <BottomSheet open={open} onClose={onClose} testId="more-sheet">
      <div className="sheet-tabs-row">
        <h2 className="sheet-title">{t('moreTitle')}</h2>
        <button type="button" className="icon-btn subtle" data-testid="more-close" aria-label={t('sheetClose')} onClick={onClose}>
          <Icon name="close" size={18} />
        </button>
      </div>

      <div className="more-body">
        <div className="menu-group-title">{t('groupDisplay')}</div>
        <div className="menu-card">
          <div className="menu-row">
            <span className="menu-label">{t('menuTheme')}</span>
            <button type="button" className="menu-value-btn" data-testid="more-theme-btn" onClick={onToggleTheme}>
              {isDark ? t('themeDark') : t('themeLight')}
            </button>
          </div>
          <div className="menu-row">
            <span className="menu-label">{t('menuAutoJacketTheme')}</span>
            <button
              type="button"
              role="switch"
              aria-checked={autoMatchJacketTheme}
              aria-label={t('menuAutoJacketTheme')}
              className={`switch-btn${autoMatchJacketTheme ? ' on' : ''}`}
              data-testid="more-auto-jacket-theme"
              onClick={onToggleAutoJacketTheme}
            >
              <span className="switch-state" data-fs-lock>
                {autoMatchJacketTheme ? t('autoThemeOn') : t('autoThemeOff')}
              </span>
              <span className="switch-track" aria-hidden="true">
                <span className="switch-knob" />
              </span>
            </button>
          </div>
          <div className="menu-row">
            <span className="menu-label">{t('menuFontSize')}</span>
            <button type="button" className="menu-value-btn" data-testid="more-fontsize-btn" aria-label={fontSizeLabel} onClick={onCycleFontSize}>
              <span className="aa-mark" aria-hidden="true">
                Aa
              </span>
              <span data-fs-lock>{fontSizeDelta > 0 ? `+${fontSizeDelta}px` : '±0'}</span>
            </button>
          </div>
          <div className="menu-row">
            <span className="menu-label">{t('menuFontSelect')}</span>
            <button type="button" className="menu-value-btn" data-testid="more-font-btn" onClick={onOpenFontPicker}>
              <span className="menu-font-name">{fontDisplayName(currentFont, t)}</span>
              <span aria-hidden="true">›</span>
            </button>
          </div>
          <div className="menu-row">
            <span className="menu-label">{t('menuLang')}</span>
            <div className="lang-pills" role="group" aria-label={t('menuLang')} data-fs-lock>
              {langs.map((l) => (
                <button
                  key={l}
                  type="button"
                  className={`lang-pill${l === lang ? ' active' : ''}`}
                  data-testid={`more-lang-${l}`}
                  aria-label={LANG_ARIA[l]}
                  aria-pressed={l === lang}
                  onClick={() => onLang(l)}
                >
                  {LANG_LABEL[l]}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="menu-group-title">{t('groupAccount')}</div>
        <div className="menu-card">
          <div className="menu-row">
            <span className="menu-label">{t('menuLogin')}</span>
            <button type="button" className="menu-value-btn" data-testid="more-account-btn" onClick={onOpenAuth}>
              <span className="menu-ellipsis">{user ? user.email || user.displayName : t('headerLogin')}</span>
              <span aria-hidden="true">›</span>
            </button>
          </div>
        </div>

        <div className="menu-group-title">{t('groupApp')}</div>
        <div className="menu-card">
          <div className="menu-row">
            <span className="menu-label">{t('menuSource')}</span>
            <span className="menu-static" data-testid="more-source">
              {trackSource === 'firestore' ? t('sourceFirestore') : trackSource === 'offline' ? t('sourceOffline') : t('sourceSample')}
            </span>
          </div>
          <div className="menu-row">
            <span className="menu-label">{t('appVersionLabel', { v: appVersion })}</span>
          </div>
          <div className="menu-row">
            <span className="menu-label">{shareLabel}</span>
            <button type="button" className="menu-value-btn" data-testid="more-share-btn" onClick={onShare}>
              <span>{t('shareBtn')}</span>
              <span aria-hidden="true">›</span>
            </button>
          </div>
          <div className="menu-row">
            <button type="button" className="menu-danger-btn" data-testid="more-clear-cache" onClick={onClearCache}>
              {t('menuClearCache')}
            </button>
          </div>
        </div>
      </div>
    </BottomSheet>
  );
}
