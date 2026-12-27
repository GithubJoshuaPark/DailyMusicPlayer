import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Header } from './components/Header';
import { PlayerCard, repeatLabelKey } from './components/PlayerCard';
import { LyricsPanel } from './components/LyricsPanel';
import { BottomSheet } from './components/BottomSheet';
import { PlaylistTab } from './components/PlaylistTab';
import { MemoTab } from './components/MemoTab';
import { AuthModal } from './components/AuthModal';
import { MoreSheet } from './components/MoreSheet';
import { FontSelectModal } from './components/FontSelectModal';
import { Toast, type ToastState, type ToastTone } from './components/Toast';
import { Icon } from './components/Icons';
import { useI18n } from './hooks/useI18n';
import { useTheme } from './hooks/useTheme';
import { useFontSize } from './hooks/useFontSize';
import { useFontSelect } from './hooks/useFontSelect';
import { useAuth } from './hooks/useAuth';
import { useMemos } from './hooks/useMemos';
import { useLyrics } from './hooks/useLyrics';
import { useMusicPlayer } from './hooks/useMusicPlayer';
import { fetchTracksFromFirestore } from './lib/firebase';
import { findActiveLineIndex } from './lib/lrc';
import { SAMPLE_TRACKS } from './lib/samples';
import { APP_VERSION } from './lib/appInfo';
import type { Track } from './types/dmp';

type SheetKind = 'playlist' | 'memo';

export default function App() {
  const { lang, langs, t, setLang } = useI18n();
  const { isDark, toggleTheme } = useTheme();
  const fontSelect = useFontSelect();
  const fontSize = useFontSize(lang);
  const auth = useAuth();

  const [remoteTracks, setRemoteTracks] = useState<Track[]>([]);
  const [sheet, setSheet] = useState<SheetKind | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((text: string, tone: ToastTone = 'info') => {
    setToast({ id: Date.now(), text, tone });
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => {
      toastTimer.current = null;
      setToast(null);
    }, 2400);
  }, []);

  useEffect(
    () => () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    },
    []
  );

  // Firestore `tracks` 조회 — 첫 페인트 뒤 한 번만 시도. 규칙 배포 전/오프라인이면 조용히 실패하고 로컬 샘플 트랙 유지.
  useEffect(() => {
    let alive = true;
    const timer = window.setTimeout(() => {
      void fetchTracksFromFirestore().then((res) => {
        if (!alive) return;
        if (res.status === 'ok' && res.tracks.length) setRemoteTracks(res.tracks);
      });
    }, 500);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, []);

  const tracks = useMemo(() => (remoteTracks.length ? remoteTracks : SAMPLE_TRACKS), [remoteTracks]);
  const trackSource: 'sample' | 'firestore' = remoteTracks.length ? 'firestore' : 'sample';
  const player = useMusicPlayer(tracks);
  const lyrics = useLyrics(player.track);
  const memos = useMemos(player.track?.id ?? null);
  const activeLyricIndex = useMemo(() => findActiveLineIndex(lyrics.lines, player.currentTime), [lyrics.lines, player.currentTime]);

  const handleRepeat = useCallback(() => {
    const mode = player.cycleRepeat();
    showToast(`${t('repeatAria')}: ${t(repeatLabelKey(mode))}`);
  }, [player, showToast, t]);

  const handleRate = useCallback(() => {
    const r = player.cycleRate();
    showToast(t('speedToast', { rate: r }));
  }, [player, showToast, t]);

  const handleSelectTrack = useCallback(
    (i: number) => {
      player.selectTrack(i);
      setSheet(null);
    },
    [player]
  );

  const handleJump = useCallback(
    (sec: number) => {
      player.seek(sec);
    },
    [player]
  );

  const handleAddMemo = useCallback(
    (text: string): boolean => {
      const m = memos.addMemo(text);
      return !!m;
    },
    [memos]
  );

  const handleRemoveMemo = useCallback(
    (id: string) => {
      memos.removeMemo(id);
      showToast(t('memoDeletedToast'));
    },
    [memos, showToast, t]
  );

  const handleClearCache = useCallback(() => {
    showToast(t('cacheClearedToast'));
    const run = async (): Promise<void> => {
      try {
        if (typeof caches !== 'undefined') {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
      } catch {
        /* ignore */
      }
      try {
        localStorage.removeItem('dmp_i18n_v1');
      } catch {
        /* ignore */
      }
      window.setTimeout(() => window.location.reload(), 450);
    };
    void run();
  }, [showToast, t]);

  const openAuthFromMore = useCallback(() => {
    setMoreOpen(false);
    setAuthOpen(true);
  }, []);

  return (
    <div className="app" data-playing={player.isPlaying ? 'true' : 'false'}>
      <div className="bg-orbs" aria-hidden="true">
        <span className="orb orb-a" />
        <span className="orb orb-b" />
        <span className="orb orb-c" />
      </div>

      <Header
        t={t}
        isDark={isDark}
        user={auth.user}
        onToggleTheme={toggleTheme}
        onOpenAuth={() => setAuthOpen(true)}
        onOpenMore={() => setMoreOpen(true)}
      />

      <main className="stage">
        <PlayerCard player={player} t={t} onCycleRepeat={handleRepeat} onCycleRate={handleRate} />
        <LyricsPanel t={t} lines={lyrics.lines} activeIndex={activeLyricIndex} onJump={handleJump} />
      </main>

      <nav className="dock" aria-label={t('sheetPlaylistTitle')}>
        <button type="button" className="dock-btn" data-testid="dock-playlist" aria-label={t('dockPlaylistAria')} onClick={() => setSheet('playlist')}>
          <Icon name="playlist" size={18} />
          <span>{t('dockPlaylist')}</span>
          <span className="dock-badge" data-fs-lock>
            {tracks.length}
          </span>
        </button>
        <button type="button" className="dock-btn" data-testid="dock-memo" aria-label={t('dockMemoAria')} onClick={() => setSheet('memo')}>
          <Icon name="memo" size={18} />
          <span>{t('dockMemo')}</span>
          {memos.memos.length > 0 && (
            <span className="dock-badge" data-fs-lock>
              {memos.memos.length}
            </span>
          )}
        </button>
      </nav>

      <BottomSheet open={sheet !== null} onClose={() => setSheet(null)} testId="sheet">
        <div className="sheet-tabs-row">
          <div className="sheet-tabs" role="tablist" aria-label={t('sheetPlaylistTitle')}>
            <button
              type="button"
              role="tab"
              aria-selected={sheet === 'playlist'}
              className={`sheet-tab${sheet === 'playlist' ? ' active' : ''}`}
              data-testid="sheet-tab-playlist"
              onClick={() => setSheet('playlist')}
            >
              <Icon name="playlist" size={16} />
              <span>{t('sheetPlaylistTitle')}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sheet === 'memo'}
              className={`sheet-tab${sheet === 'memo' ? ' active' : ''}`}
              data-testid="sheet-tab-memo"
              onClick={() => setSheet('memo')}
            >
              <Icon name="memo" size={16} />
              <span>{t('sheetMemoTitle')}</span>
            </button>
          </div>
          <button type="button" className="icon-btn subtle" data-testid="sheet-close" aria-label={t('sheetClose')} onClick={() => setSheet(null)}>
            <Icon name="close" size={18} />
          </button>
        </div>
        {sheet === 'playlist' && (
          <PlaylistTab t={t} tracks={tracks} currentIndex={player.index} isPlaying={player.isPlaying} source={trackSource} onSelect={handleSelectTrack} />
        )}
        {sheet === 'memo' && (
          <MemoTab
            t={t}
            track={player.track}
            user={auth.user}
            memos={memos.memos}
            onAdd={handleAddMemo}
            onRemove={handleRemoveMemo}
            onToast={showToast}
          />
        )}
      </BottomSheet>

      <MoreSheet
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        t={t}
        lang={lang}
        langs={langs}
        onLang={setLang}
        isDark={isDark}
        onToggleTheme={toggleTheme}
        fontSizeLabel={fontSize.label}
        fontSizeDelta={fontSize.delta}
        onCycleFontSize={fontSize.cycle}
        currentFont={fontSelect.currentFont}
        onOpenFontPicker={fontSelect.openPicker}
        user={auth.user}
        onOpenAuth={openAuthFromMore}
        trackSource={trackSource}
        appVersion={APP_VERSION}
        onClearCache={handleClearCache}
      />

      <FontSelectModal
        open={fontSelect.open}
        t={t}
        fonts={fontSelect.fonts}
        fontId={fontSelect.fontId}
        onPick={fontSelect.applyFont}
        onClose={fontSelect.closePicker}
      />

      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} auth={auth} t={t} onToast={showToast} />

      <Toast toast={toast} />
      <div className={`pkl-fs-badge${fontSize.badge.visible ? ' show' : ''}`} aria-hidden="true" data-testid="fontsize-badge">
        {fontSize.badge.text}
      </div>
    </div>
  );
}
