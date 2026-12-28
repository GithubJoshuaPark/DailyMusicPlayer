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
import { UploadSheet } from './components/UploadSheet';
import { ConfirmDialog } from './components/ConfirmDialog';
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
import { analyzeJacketUrl } from './lib/jacketTheme';
import { findActiveLineIndex } from './lib/lrc';
import { SAMPLE_TRACKS } from './lib/samples';
import { APP_VERSION } from './lib/appInfo';
import {
  TrackError,
  changeTrackVisibility,
  deleteErrorKey,
  deleteTrack,
  forgetResolvedMedia,
  resolvePrivateMedia,
  updateTrackMemo,
  visibilityErrorKey,
  type ResolvedMedia,
} from './lib/trackStore';
import type { Track, TrackVisibility } from './types/dmp';

type SheetKind = 'playlist' | 'memo';

/** 비공개 Firestore 트랙은 작성자 인증 object URL 이 준비될 때까지 직접 주소를 노출하지 않는다 */
function applyResolvedMedia(tr: Track, res?: ResolvedMedia): Track {
  if (tr.source !== 'firestore' || tr.visibility !== 'private') return tr;
  return {
    ...tr,
    audioSrc: res?.audioSrc ?? '',
    videoSrc: res?.videoSrc,
    jacketSrc: res?.jacketSrc ?? '',
    lrcUrl: undefined,
  };
}

export default function App() {
  const { lang, langs, t, setLang } = useI18n();
  const {
    isDark,
    toggleTheme,
    autoMatchJacketTheme,
    setAutoMatchJacketTheme,
    enterTrack,
    applyDynamicTheme,
    refreshTrackTheme,
  } = useTheme();
  const fontSelect = useFontSelect();
  const fontSize = useFontSize(lang);
  const auth = useAuth();

  const [remoteTracks, setRemoteTracks] = useState<Track[]>([]);
  /** PR #13 — Firestore 첫 조회가 실제 결과(성공 · 0건 · 실패/오프라인)를 돌려주기 전까지는 로컬 샘플 트랙을 노출/선로딩하지 않는다 */
  const [initialLoadDone, setInitialLoadDone] = useState(false);
  const [mediaResolved, setMediaResolved] = useState<Record<string, ResolvedMedia>>({});
  const [sheet, setSheet] = useState<SheetKind | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [confirmTrack, setConfirmTrack] = useState<Track | null>(null);
  const [busyDocId, setBusyDocId] = useState<string | null>(null);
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

  // Firestore `tracks` 조회 — Auth 상태가 확정된 뒤(로그인 시 내 비공개 곡 포함) 한 번.
  // 규칙 오류/오프라인이면 조용히 실패하고 로컬 샘플 트랙 유지(콘솔 에러 없음).
  // PR #13 — 조회 결과가 오기 전에는 `initialLoadDone=false` 로 tracks 를 비워 둔다: 샘플 MP3 를 <audio src> 에
  // 먼저 걸었다가 공개 곡 도착 시 중단(ERR_ABORTED)시키는 선로딩 트래픽을 없앤다. 실제로 실패 · 오프라인 · 0건일 때만
  // 기존처럼 로컬 샘플 트랙으로 폴백한다.
  const authReady = auth.ready;
  const authUid = auth.user?.uid ?? null;
  useEffect(() => {
    if (!authReady) return undefined;
    let alive = true;
    const timer = window.setTimeout(() => {
      void fetchTracksFromFirestore(authUid).then((res) => {
        if (!alive) return;
        if (res.status === 'ok' || res.status === 'empty') setRemoteTracks(res.tracks);
        setInitialLoadDone(true);
      });
    }, 300);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [authReady, authUid]);

  const tracks = useMemo(
    () => (initialLoadDone ? (remoteTracks.length ? remoteTracks : SAMPLE_TRACKS) : []),
    [initialLoadDone, remoteTracks]
  );
  const trackSource: 'sample' | 'firestore' = initialLoadDone && !remoteTracks.length ? 'sample' : 'firestore';
  const playableTracks = useMemo(() => tracks.map((tr) => applyResolvedMedia(tr, mediaResolved[tr.id])), [tracks, mediaResolved]);
  const player = useMusicPlayer(playableTracks);
  /** PR #12 — 현재 곡의 자켓 isDark (Firestore 값 또는 로컬 폴백 분석 결과, 미상이면 null) */
  const currentAutoIsDarkRef = useRef<boolean | null>(null);
  /** 자켓 URL → 분석 결과(boolean | null) 메모리 캐시 — 기존 트랙 1회 로컬 분석 */
  const jacketThemeCacheRef = useRef<Map<string, boolean | null>>(new Map());
  const lyrics = useLyrics(player.track);
  const currentTrack = tracks[player.index] ?? null;
  const memos = useMemos(currentTrack?.id ?? null);
  const activeLyricIndex = useMemo(
    () => (lyrics.plain ? -1 : findActiveLineIndex(lyrics.lines, player.currentTime)),
    [lyrics.plain, lyrics.lines, player.currentTime]
  );

  // 비공개 트랙(작성자 본인)의 미디어 · 자켓을 인증된 Storage SDK 로 읽어 object URL 로 바꾼다.
  useEffect(() => {
    const tr = player.track;
    if (!tr || tr.source !== 'firestore' || tr.visibility !== 'private' || !tr.docId) return undefined;
    if (mediaResolved[tr.id]) return undefined;
    let alive = true;
    void resolvePrivateMedia(tr).then((res) => {
      if (!alive || !res) return;
      setMediaResolved((prev) => (prev[tr.id] ? prev : { ...prev, [tr.id]: res }));
    });
    return () => {
      alive = false;
    };
  }, [player.track, mediaResolved]);

  // PR #12 — 곡별 자켓 동적 테마: 곡 선택(대기) · 곡 전환 시 isDark 자동 매칭.
  //  - track.isDark 가 boolean 이면 재분석 없이 즉시 신뢰한다.
  //  - 아직 없는 기존 트랙(undefined)만 자켓 URL 로 1회 로컬 WCAG 분석(실패 시 기존 테마 유지).
  const playerTrackId = player.track?.id ?? '';
  const playerTrackJacket = player.track?.jacketSrc ?? '';
  const playerTrackIsDark = player.track?.isDark;
  useEffect(() => {
    const tr = player.track;
    if (!tr) return undefined;
    const key = `${tr.source}:${tr.id}`;
    const known: boolean | null = typeof tr.isDark === 'boolean' ? tr.isDark : null;
    currentAutoIsDarkRef.current = known;
    enterTrack(key, known);
    if (known !== null) return undefined;
    if (!autoMatchJacketTheme) return undefined;
    if (!tr.jacketSrc) return undefined;
    const cache = jacketThemeCacheRef.current;
    if (cache.has(tr.jacketSrc)) {
      const cached = cache.get(tr.jacketSrc);
      if (typeof cached === 'boolean') {
        currentAutoIsDarkRef.current = cached;
        applyDynamicTheme(cached);
      }
      return undefined;
    }
    let alive = true;
    void analyzeJacketUrl(tr.jacketSrc).then((res) => {
      const value = res ? res.isDark : null;
      cache.set(tr.jacketSrc, value);
      if (!alive || !res) return;
      currentAutoIsDarkRef.current = res.isDark;
      applyDynamicTheme(res.isDark);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerTrackId, playerTrackJacket, playerTrackIsDark, autoMatchJacketTheme, enterTrack, applyDynamicTheme]);

  // play — 재생 시작 시점에 현재 곡 isDark 로 자동 매칭(현재 곡 수동 오버라이드 중이면 훅이 스킵)
  useEffect(() => {
    if (!player.isPlaying) return;
    const v = currentAutoIsDarkRef.current;
    if (typeof v === 'boolean') refreshTrackTheme(v);
  }, [player.isPlaying, refreshTrackTheme]);

  // finished(ended) — 곡 종료 후 다음 곡 · 반복 전환 시 자동 매칭
  useEffect(() => {
    if (player.endedCount === 0) return;
    const v = currentAutoIsDarkRef.current;
    if (typeof v === 'boolean') refreshTrackTheme(v);
  }, [player.endedCount, refreshTrackTheme]);

  const handleToggleAutoJacketTheme = useCallback(() => {
    setAutoMatchJacketTheme(!autoMatchJacketTheme, currentAutoIsDarkRef.current);
  }, [autoMatchJacketTheme, setAutoMatchJacketTheme]);

  const jacketOverrides = useMemo(() => {
    const out: Record<string, string> = {};
    for (const id of Object.keys(mediaResolved)) {
      const j = mediaResolved[id]?.jacketSrc;
      if (j) out[id] = j;
    }
    return out;
  }, [mediaResolved]);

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

  const handleOpenUpload = useCallback(() => {
    if (!auth.user) {
      setSheet(null);
      setAuthOpen(true);
      showToast(t('uploadLoginNeededToast'));
      return;
    }
    setSheet(null);
    setUploadOpen(true);
  }, [auth.user, showToast, t]);

  const handleUploaded = useCallback(
    (tr: Track) => {
      setRemoteTracks((prev) => [tr, ...prev.filter((p) => p.docId !== tr.docId)]);
      setUploadOpen(false);
      setSheet(null);
      // 새 곡을 맨 위에 넣고 자동 선택한다 — 업로드 직후라 자동 재생은 하지 않는다.
      player.selectTrack(0, false);
      if (tr.source === 'firestore' && tr.visibility === 'private') {
        void resolvePrivateMedia(tr).then((res) => {
          if (!res) return;
          setMediaResolved((prev) => (prev[tr.id] ? prev : { ...prev, [tr.id]: res }));
        });
      }
    },
    [player]
  );

  const handleToggleVisibility = useCallback(
    async (track: Track) => {
      if (!auth.user || track.source !== 'firestore' || !track.docId || track.authorUid !== auth.user.uid) return;
      const next: TrackVisibility = track.visibility === 'private' ? 'public' : 'private';
      setBusyDocId(track.docId);
      try {
        await changeTrackVisibility(track, next);
        setRemoteTracks((prev) => prev.map((p) => (p.docId === track.docId ? { ...p, visibility: next } : p)));
        showToast(next === 'public' ? t('visChangedPublicToast') : t('visChangedPrivateToast'), 'success');
      } catch (e) {
        showToast(t(visibilityErrorKey(e)), 'error');
      } finally {
        setBusyDocId(null);
      }
    },
    [auth.user, showToast, t]
  );

  const handleRequestDelete = useCallback((track: Track) => {
    setConfirmTrack(track);
  }, []);

  const handleConfirmDelete = useCallback(async () => {
    const track = confirmTrack;
    if (!track || !track.docId) return;
    setBusyDocId(track.docId);
    try {
      await deleteTrack(track);
      if (player.track?.id === track.id) player.pause();
      forgetResolvedMedia(track.id);
      setMediaResolved((prev) => {
        if (!(track.id in prev)) return prev;
        const next = { ...prev };
        delete next[track.id];
        return next;
      });
      setRemoteTracks((prev) => prev.filter((p) => p.docId !== track.docId));
      setConfirmTrack(null);
      showToast(t('trackDeletedToast'), 'success');
    } catch (e) {
      setConfirmTrack(null);
      showToast(t(deleteErrorKey(e)), 'error');
    } finally {
      setBusyDocId(null);
    }
  }, [confirmTrack, player, showToast, t]);

  const handleSaveTrackMemo = useCallback(
    async (track: Track, memo: string): Promise<boolean> => {
      try {
        const saved = await updateTrackMemo(track, memo);
        setRemoteTracks((prev) => prev.map((p) => (p.docId === track.docId ? { ...p, memo: saved || undefined } : p)));
        showToast(t('trackMemoSavedToast'), 'success');
        return true;
      } catch (e) {
        const key = e instanceof TrackError ? e.i18nKey : 'trackMemoSaveError';
        showToast(t(key), 'error');
        return false;
      }
    },
    [showToast, t]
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

  const openAuthFromComments = useCallback(() => {
    setAuthOpen(true);
  }, []);

  return (
    <div className="app" data-playing={player.isPlaying ? 'true' : 'false'}>
      {/* PR #12 — 테마 전환 시 라이트 ↔ 다크 배경 그라디언트 크로스페이드 레이어 */}
      <div className="theme-fade-layer" aria-hidden="true" data-testid="theme-fade-layer" />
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
        <LyricsPanel t={t} lines={lyrics.lines} activeIndex={activeLyricIndex} onJump={handleJump} plain={lyrics.plain === true} />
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
          <PlaylistTab
            t={t}
            tracks={tracks}
            currentIndex={player.index}
            isPlaying={player.isPlaying}
            source={trackSource}
            user={auth.user}
            jacketOverrides={jacketOverrides}
            busyDocId={busyDocId}
            onSelect={handleSelectTrack}
            onOpenUpload={handleOpenUpload}
            onToggleVisibility={(tr) => void handleToggleVisibility(tr)}
            onRequestDelete={handleRequestDelete}
          />
        )}
        {sheet === 'memo' && (
          <MemoTab
            t={t}
            track={currentTrack}
            user={auth.user}
            memos={memos.memos}
            onAdd={handleAddMemo}
            onRemove={handleRemoveMemo}
            onToast={showToast}
            onOpenAuth={openAuthFromComments}
            onSaveTrackMemo={handleSaveTrackMemo}
          />
        )}
      </BottomSheet>

      <UploadSheet
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        t={t}
        user={auth.user}
        onOpenAuth={() => setAuthOpen(true)}
        onUploaded={handleUploaded}
        onToast={showToast}
      />

      <ConfirmDialog
        open={confirmTrack !== null}
        title={t('confirmDeleteTitle')}
        desc={t('confirmDeleteDesc')}
        confirmLabel={t('confirmDelete')}
        cancelLabel={t('confirmCancel')}
        busy={busyDocId !== null && busyDocId === confirmTrack?.docId}
        onCancel={() => setConfirmTrack(null)}
        onConfirm={() => void handleConfirmDelete()}
      />

      <MoreSheet
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        t={t}
        lang={lang}
        langs={langs}
        onLang={setLang}
        isDark={isDark}
        onToggleTheme={toggleTheme}
        autoMatchJacketTheme={autoMatchJacketTheme}
        onToggleAutoJacketTheme={handleToggleAutoJacketTheme}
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
