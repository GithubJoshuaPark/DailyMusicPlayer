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
import { EditTrackSheet } from './components/EditTrackSheet';
import { LyricsModal } from './components/LyricsModal';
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
import { clearMediaCache, evictTrackMedia, mediaCacheKey, peekCachedMediaUrl } from './lib/mediaCache';
import { hydrateSnapshotMedia, loadTracksMetaSnapshot, saveTracksMetaSnapshot } from './lib/trackSnapshot';
import { findActiveLineIndex } from './lib/lrc';
import { SAMPLE_TRACKS } from './lib/samples';
import { APP_VERSION } from './lib/appInfo';
import {
  isShareableTrack,
  matchesDeepLinkTrack,
  readTrackDeepLinkId,
  resolveShareUrl,
  shareContent,
} from './lib/shareTrack';
import {
  TrackError,
  adminDeleteErrorKey,
  adminVisibilityErrorKey,
  deleteErrorKey,
  deleteTrack,
  deleteTrackByAdmin,
  forgetResolvedMedia,
  resolvePrivateMedia,
  setTrackVisibility,
  updateTrackMemo,
  visibilityErrorKey,
  type ResolvedMedia,
  type TrackMetaUpdateResult,
} from './lib/trackStore';
import type { Track, TrackVisibility } from './types/dmp';

type SheetKind = 'playlist' | 'memo';

/** 비공개 Firestore 트랙은 작성자 인증 object URL 이 준비될 때까지 직접 주소를 노출하지 않는다 */
function applyResolvedMedia(tr: Track, res?: ResolvedMedia): Track {
  if (tr.source !== 'firestore' || tr.visibility !== 'private') {
    // PR #14 — 공개 곡(오프라인 스냅샷 복원 포함): IndexedDB 캐시 자켓 blob URL 이 있으면 우선 표시
    return res?.jacketSrc && res.jacketSrc !== tr.jacketSrc ? { ...tr, jacketSrc: res.jacketSrc } : tr;
  }
  return {
    ...tr,
    audioSrc: res?.audioSrc ?? '',
    videoSrc: res?.videoSrc,
    jacketSrc: res?.jacketSrc ?? '',
    lrcUrl: undefined,
  };
}

/** UI 출처 칩 — Firestore 실시간 / 오프라인 스냅샷 복원 / 로컬 샘플 */
type TrackSourceKind = 'firestore' | 'offline' | 'sample';

/** PR #21 — online · visibilitychange 자동 재조회 최소 간격(과다 호출 방지) */
const TRACKS_REFRESH_THROTTLE_MS = 12000;
/** PR #21 — 실패/오프라인 뒤 online 복귀 재조회는 성공 throttle 과 별개로 이 간격만 막는다 */
const TRACKS_REFRESH_MIN_GAP_MS = 3000;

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
  /** PR #20 — 관리자 이중 판별 결과 (Custom Claim admin + user_profile.roles admin + email_verified) */
  const isAdmin = auth.user?.isAdmin === true;

  const [remoteTracks, setRemoteTracks] = useState<Track[]>([]);
  /** PR #14 — Firestore 실패/오프라인/타임아웃 시 `dmp_tracks_meta_v1` 스냅샷에서 복원한 공개 곡 */
  const [offlineTracks, setOfflineTracks] = useState<Track[]>([]);
  /** PR #21 — 삭제 즉시 오프라인 저장본에서도 곡을 빼고 스냅샷을 같은 목록으로 갱신하기 위한 최신값 ref */
  const remoteTracksRef = useRef<Track[]>([]);
  const offlineTracksRef = useRef<Track[]>([]);
  useEffect(() => {
    remoteTracksRef.current = remoteTracks;
  }, [remoteTracks]);
  useEffect(() => {
    offlineTracksRef.current = offlineTracks;
  }, [offlineTracks]);
  /** PR #13 — Firestore 첫 조회가 실제 결과(성공 · 0건 · 실패/오프라인)를 돌려주기 전까지는 로컬 샘플 트랙을 노출/선로딩하지 않는다 */
  const [initialLoadDone, setInitialLoadDone] = useState(false);
  const [mediaResolved, setMediaResolved] = useState<Record<string, ResolvedMedia>>({});
  const [sheet, setSheet] = useState<SheetKind | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  /** PR #23 — 곡 정보 수정 시트 대상 (본인 곡 또는 관리자 타인 곡) */
  const [editTrack, setEditTrack] = useState<Track | null>(null);
  const editAdminMode = !!editTrack && isAdmin && editTrack.authorUid !== auth.user?.uid;
  /** PR #24 — 읽기 전용 가사 모달 대상 곡 (현재 재생 중인 곡과 달라도 된다 · 재생은 그대로 유지) */
  const [lyricsTrack, setLyricsTrack] = useState<Track | null>(null);
  const [confirmTrack, setConfirmTrack] = useState<Track | null>(null);
  /** PR #20 — 삭제 확인 모달이 관리자 타인 곡 삭제 모드인지 (isAdmin && 작성자 본인 아님) */
  const confirmAdmin = !!confirmTrack && isAdmin && confirmTrack.authorUid !== auth.user?.uid;
  const [busyDocId, setBusyDocId] = useState<string | null>(null);
  /** 공유 딥링크 `?track=` — 최초 트랙 목록 로드 완료 뒤 1회만 적용한다 */
  const deepLinkTrackIdRef = useRef<string | null>(typeof window !== 'undefined' ? readTrackDeepLinkId(window.location.search) : null);
  const deepLinkAppliedRef = useRef(false);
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

  // Firestore `tracks` 조회 — Auth 상태가 확정된 뒤(로그인 시 내 비공개 곡 포함) 첫 부팅 1회 + PR #21 재조회 공용.
  // 규칙 오류/오프라인이면 조용히 실패하고 콘솔 에러 없음.
  // PR #13 — 조회 결과가 오기 전에는 `initialLoadDone=false` 로 tracks 를 비워 둔다: 샘플 MP3 를 <audio src> 에
  // 먼저 걸었다가 공개 곡 도착 시 중단(ERR_ABORTED)시키는 선로딩 트래픽을 없앤다.
  // PR #14 — 비행기 모드 폴백 순서: ① 성공(ok · 1곡 이상) → Firestore 목록 + 공개 곡 메타 스냅샷 갱신
  //          ② 실패/오프라인/타임아웃(또는 오프라인 빈 응답) → `dmp_tracks_meta_v1` 스냅샷 복원(있을 때 · IndexedDB 캐시 hydrate)
  //          ③ 스냅샷도 없을 때만 → 기존 로컬 `SAMPLE_TRACKS` 폴백.
  // PR #21 — 첫 부팅 타임아웃 등으로 `오프라인 저장본` 폴백이 걸린 뒤에도 `online` 이벤트 · `visibilitychange`(visible 복귀)로
  //          자동 재조회한다(진행 중 중복 가드 + 12초 throttle). 성공(ok)하면 `remoteTracks` 교체 + `offlineTracks` 해제 +
  //          스냅샷 최신화로 `오프라인 저장본` 배지가 즉시 사라진다.
  const authReady = auth.ready;
  const authUid = auth.user?.uid ?? null;
  const refreshSeqRef = useRef(0);
  const refreshInFlightRef = useRef(false);
  const lastRefreshAtRef = useRef(0);
  const lastRefreshOkAtRef = useRef(0);
  const initialLoadDoneRef = useRef(false);
  const remoteCountRef = useRef(0);
  useEffect(() => {
    remoteCountRef.current = remoteTracks.length;
  }, [remoteTracks]);

  const refreshRemoteTracks = useCallback(
    async (force = false): Promise<void> => {
      if (!authReady) return;
      const now = Date.now();
      if (!force) {
        if (refreshInFlightRef.current) return;
        // 이벤트 폭주 방지(3초) — 성공 뒤에는 12초 throttle. 실패/오프라인 상태에서는 online 복귀 시 바로 재조회한다.
        if (now - lastRefreshAtRef.current < TRACKS_REFRESH_MIN_GAP_MS) return;
        if (now - lastRefreshOkAtRef.current < TRACKS_REFRESH_THROTTLE_MS) return;
      }
      const seq = ++refreshSeqRef.current;
      refreshInFlightRef.current = true;
      lastRefreshAtRef.current = now;
      try {
        const res = await fetchTracksFromFirestore(authUid);
        if (seq !== refreshSeqRef.current) return;
        const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
        if (res.status === 'ok') {
          // 온라인 재조회 성공 — 오프라인 저장본은 즉시 해제하고 스냅샷을 최신 공개 목록으로 갱신한다
          setRemoteTracks(res.tracks);
          setOfflineTracks([]);
          saveTracksMetaSnapshot(res.tracks);
          lastRefreshOkAtRef.current = Date.now();
        } else if (res.status === 'empty' && !offline) {
          // 온라인에서 0곡 확인 — 오프라인 저장본 배지 · 이전 목록이 남지 않게 비운다
          setRemoteTracks(res.tracks);
          setOfflineTracks([]);
          saveTracksMetaSnapshot([]);
          lastRefreshOkAtRef.current = Date.now();
        } else if (!initialLoadDoneRef.current || remoteCountRef.current === 0) {
          // 실패/오프라인/타임아웃 → 스냅샷 복원 (이미 온라인 목록을 표시 중이면 조용히 기존 목록 유지)
          const snap = (res.status !== 'empty' || offline ? loadTracksMetaSnapshot() : []) ?? [];
          if (snap.length) {
            // 캐시된 오디오/자켓/가사 blob 을 메모리 맵으로 올린 뒤 트랙을 노출한다(네트워크 요청 0회)
            await hydrateSnapshotMedia(snap);
            if (seq !== refreshSeqRef.current) return;
            const jackets: Record<string, ResolvedMedia> = {};
            for (const tr of snap) {
              const j = peekCachedMediaUrl(mediaCacheKey(tr, 'jacket'));
              if (j) jackets[tr.id] = { jacketSrc: j };
            }
            if (Object.keys(jackets).length) setMediaResolved((prev) => ({ ...jackets, ...prev }));
            setOfflineTracks(snap);
          }
        }
        initialLoadDoneRef.current = true;
        setInitialLoadDone(true);
      } finally {
        if (seq === refreshSeqRef.current) refreshInFlightRef.current = false;
      }
    },
    [authReady, authUid]
  );

  useEffect(() => {
    if (!authReady) return undefined;
    let alive = true;
    const timer = window.setTimeout(() => {
      if (alive) void refreshRemoteTracks(true);
    }, 300);
    const onOnline = () => {
      if (alive) void refreshRemoteTracks();
    };
    const onVisibilityChange = () => {
      if (alive && document.visibilityState === 'visible') void refreshRemoteTracks();
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      refreshSeqRef.current += 1;
      refreshInFlightRef.current = false;
    };
  }, [authReady, refreshRemoteTracks]);

  // PR #14 — Firestore 공개 목록이 갱신될 때마다(첫 조회 성공 · 업로드 · 공개 범위 전환 · 삭제 · 메모) 비행기 모드용 메타 스냅샷을 최신화한다.
  // 공개 → 비공개로 바꾼 곡은 스냅샷에서도 즉시 빠진다(비공개 곡은 절대 저장하지 않음).
  useEffect(() => {
    if (!remoteTracks.length) return;
    saveTracksMetaSnapshot(remoteTracks);
  }, [remoteTracks]);

  const tracks = useMemo(() => {
    if (!initialLoadDone) return [];
    if (remoteTracks.length) return remoteTracks;
    if (offlineTracks.length) return offlineTracks;
    return SAMPLE_TRACKS;
  }, [initialLoadDone, remoteTracks, offlineTracks]);
  const trackSource: TrackSourceKind = !initialLoadDone || remoteTracks.length ? 'firestore' : offlineTracks.length ? 'offline' : 'sample';
  const playableTracks = useMemo(() => tracks.map((tr) => applyResolvedMedia(tr, mediaResolved[tr.id])), [tracks, mediaResolved]);
  const player = useMusicPlayer(playableTracks);
  /** PR #12 — 현재 곡의 자켓 isDark (Firestore 값 또는 로컬 폴백 분석 결과, 미상이면 null) */
  const currentAutoIsDarkRef = useRef<boolean | null>(null);
  /** 자켓 URL → 분석 결과(boolean | null) 메모리 캐시 — 기존 트랙 1회 로컬 분석 */
  const jacketThemeCacheRef = useRef<Map<string, boolean | null>>(new Map());
  const lyrics = useLyrics(player.track);
  const currentTrack = tracks[player.index] ?? null;
  const memos = useMemos(currentTrack?.id ?? null);

  // 공유 딥링크 `?track={id}` — 초기 트랙 목록 로드가 끝난 뒤 해당 곡을 자동 선택한다(재생은 하지 않음).
  //  못 찾으면 기존 기본 동작(첫 곡)을 그대로 유지한다. docId · id · `fs-{docId}` 어느 형식도 매칭.
  useEffect(() => {
    if (deepLinkAppliedRef.current) return;
    if (!initialLoadDone) return;
    const deepLinkId = deepLinkTrackIdRef.current;
    if (!deepLinkId) return;
    deepLinkAppliedRef.current = true;
    const idx = tracks.findIndex((tr) => matchesDeepLinkTrack(tr, deepLinkId));
    if (idx >= 0) player.selectTrack(idx, false);
  }, [initialLoadDone, tracks, player]);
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
    /* P0-② — 자켓 테마 캐시 키: jacketSrc 단독이 아니라 revision · updatedAt 포함 키 */
    const jacketThemeKey = `${mediaCacheKey(tr, 'jacket')}|${tr.jacketSrc}`;
    if (cache.has(jacketThemeKey)) {
      const cached = cache.get(jacketThemeKey);
      if (typeof cached === 'boolean') {
        currentAutoIsDarkRef.current = cached;
        applyDynamicTheme(cached);
      }
      return undefined;
    }
    let alive = true;
    void analyzeJacketUrl(tr.jacketSrc).then((res) => {
      const value = res ? res.isDark : null;
      cache.set(jacketThemeKey, value);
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
      if (!auth.user || track.source !== 'firestore' || !track.docId) return;
      const isOwner = track.authorUid === auth.user.uid;
      const adminMode = !isOwner;
      // 본인 곡도 아니고 관리자도 아니면 무시 (기존 동작 그대로)
      if (adminMode && !isAdmin) return;
      const next: TrackVisibility = track.visibility === 'private' ? 'public' : 'private';
      setBusyDocId(track.docId);
      try {
        // PR #20 — 관리자 타인 곡은 클라이언트 updateDoc 생략 · HQ updateTrackVisibility 만 호출(서버가 원자적 갱신)
        await setTrackVisibility(track, next, { admin: adminMode });
        setRemoteTracks((prev) => prev.map((p) => (p.docId === track.docId ? { ...p, visibility: next } : p)));
        const toastKey = adminMode
          ? next === 'public'
            ? 'adminVisChangedPublicToast'
            : 'adminVisChangedPrivateToast'
          : next === 'public'
            ? 'visChangedPublicToast'
            : 'visChangedPrivateToast';
        showToast(t(toastKey), 'success');
      } catch (e) {
        showToast(t(adminMode ? adminVisibilityErrorKey(e) : visibilityErrorKey(e)), 'error');
      } finally {
        setBusyDocId(null);
      }
    },
    [auth.user, isAdmin, showToast, t]
  );

  const handleRequestEdit = useCallback(
    (track: Track) => {
      if (!auth.user || track.source !== 'firestore' || !track.docId) return;
      const isOwner = track.authorUid === auth.user.uid;
      if (!isOwner && !isAdmin) return;
      setEditTrack(track);
    },
    [auth.user, isAdmin]
  );

  /** PR #23 — `updateTrackMeta` 성공 결과를 목록 · 오프라인 저장본 · 스냅샷에 즉시 반영 */
  const handleTrackMetaSaved = useCallback((track: Track, result: TrackMetaUpdateResult) => {
    const docId = track.docId;
    if (!docId) return;
    const revision = result.revision;
    const updatedAt = result.updatedAt ?? Date.now();
    const applyMeta = (p: Track): Track =>
      p.docId === docId
        ? {
            ...p,
            title: result.title,
            artist: result.artist,
            verseRef: result.verseRef || undefined,
            verseKey: result.verseKey || undefined,
            pack: result.pack || undefined,
            memo: result.memo || undefined,
            revision,
            updatedAt,
          }
        : p;
    const nextRemote = remoteTracksRef.current.map(applyMeta);
    const nextOffline = offlineTracksRef.current.map(applyMeta);
    setRemoteTracks(nextRemote);
    setOfflineTracks(nextOffline);
    saveTracksMetaSnapshot(nextRemote.length ? nextRemote : nextOffline);
    // P1-⑤ — revision · updatedAt 이 올라가면 mediaCacheKey 가 새 키로 바뀌므로, 이전 키의 오디오 · 자켓 · 가사 캐시가
    //        고아로 남지 않게 트랙 미디어 캐시를 정리한다(void · 실패 무예외). 지금은 아직 새 키 항목이 없어 구 키만 지워지고,
    //        새 메타의 미디어는 다음 재생/프리페치 때 새 키로 다시 캐시된다.
    void evictTrackMedia(track.id);
    //        함께 지워진 blob Object URL 을 가리키던 해석본(자켓 override)도 비워 끊긴 이미지 참조를 막는다.
    setMediaResolved((prev) => {
      if (!(track.id in prev)) return prev;
      const next = { ...prev };
      delete next[track.id];
      return next;
    });
    setEditTrack(null);
  }, []);

  const handleRequestDelete = useCallback((track: Track) => {
    setConfirmTrack(track);
  }, []);

  /** PR #24 — 모든 곡의 `📄 가사` 버튼 → 읽기 전용 가사 모달 (재생은 건드리지 않는다) */
  const handleRequestLyrics = useCallback((track: Track) => {
    setLyricsTrack(track);
  }, []);

  const handleConfirmDelete = useCallback(async () => {
    const track = confirmTrack;
    if (!track || !track.docId) return;
    const adminMode = confirmAdmin;
    setBusyDocId(track.docId);
    try {
      let counts: { storageFiles?: number; comments?: number } | undefined;
      if (adminMode) {
        // PR #20 — 관리자 타인 곡: HQ deleteSongAndEtcByAdmin 이 Storage · 댓글 · 트랙 문서를 삭제
        const res = await deleteTrackByAdmin(track);
        counts = res?.counts;
      } else {
        await deleteTrack(track);
      }
      if (player.track?.id === track.id) player.pause();
      forgetResolvedMedia(track.id);
      setMediaResolved((prev) => {
        if (!(track.id in prev)) return prev;
        const next = { ...prev };
        delete next[track.id];
        return next;
      });
      // PR #21 — 삭제 즉시 Firestore 목록 · 오프라인 저장본 · 스냅샷을 같은 목록으로 맞춘다(0곡이 되어도 빈 스냅샷 저장)
      const nextRemote = remoteTracksRef.current.filter((p) => p.docId !== track.docId);
      const nextOffline = offlineTracksRef.current.filter((p) => p.docId !== track.docId);
      setRemoteTracks(nextRemote);
      setOfflineTracks(nextOffline);
      saveTracksMetaSnapshot(nextRemote.length ? nextRemote : nextOffline);
      setConfirmTrack(null);
      showToast(
        adminMode
          ? t('adminDeletedToast', { files: counts?.storageFiles ?? 0, comments: counts?.comments ?? 0 })
          : t('trackDeletedToast'),
        'success'
      );
    } catch (e) {
      setConfirmTrack(null);
      showToast(t(adminMode ? adminDeleteErrorKey(e) : deleteErrorKey(e)), 'error');
    } finally {
      setBusyDocId(null);
    }
  }, [confirmAdmin, confirmTrack, player, showToast, t]);

  const handleSaveTrackMemo = useCallback(
    async (track: Track, memo: string): Promise<boolean> => {
      try {
        const saved = await updateTrackMemo(track, memo);
        const applyMemo = (p: Track): Track =>
          p.docId === track.docId ? { ...p, memo: saved || undefined } : p;
        // P1-⑧(b) — 온라인 목록만이 아니라 오프라인 저장본 · 메타 스냅샷도 함께 갱신한다.
        //            비행기 모드/스냅샷 복원 상태에서도 방금 저장한 메모가 유실되지 않게 한다.
        const nextRemote = remoteTracksRef.current.map(applyMemo);
        const nextOffline = offlineTracksRef.current.map(applyMemo);
        setRemoteTracks(nextRemote);
        setOfflineTracks(nextOffline);
        saveTracksMetaSnapshot(nextRemote.length ? nextRemote : nextOffline);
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
        await clearMediaCache();
      } catch {
        /* ignore */
      }
      try {
        localStorage.removeItem('dmp_i18n_v1');
        localStorage.removeItem('dmp_tracks_meta_v1');
        localStorage.removeItem('dmp_verse_index_v1');
      } catch {
        /* ignore */
      }
      window.setTimeout(() => window.location.reload(), 450);
    };
    void run();
  }, [showToast, t]);

  /** 공유하기 — 공개 Firestore 곡이면 곡별 OG 엔드포인트, 아니면 앱 기본 주소를 공유(미지원 시 클립보드 복사) */
  const handleShare = useCallback(async () => {
    const track = currentTrack;
    const shareable = isShareableTrack(track);
    const url = resolveShareUrl(track, lang);
    const title = shareable && track ? `${track.title} — Daily Music Player` : 'Daily Music Player';
    const text =
      shareable && track
        ? t('shareTrackText', { title: track.title, artist: track.artist || 'Daily Music Player' })
        : t('shareAppText');
    const outcome = await shareContent({ title, text, url });
    if (outcome === 'copied') showToast(t('shareCopiedToast'));
    else if (outcome === 'failed') showToast(t('shareErrorToast'), 'error');
  }, [currentTrack, lang, showToast, t]);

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
            isAdmin={isAdmin}
            jacketOverrides={jacketOverrides}
            busyDocId={busyDocId}
            onSelect={handleSelectTrack}
            onOpenUpload={handleOpenUpload}
            onToggleVisibility={(tr) => void handleToggleVisibility(tr)}
            onRequestEdit={handleRequestEdit}
            onRequestDelete={handleRequestDelete}
            onRequestLyrics={handleRequestLyrics}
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
        lang={lang}
        user={auth.user}
        onOpenAuth={() => setAuthOpen(true)}
        onUploaded={handleUploaded}
        onToast={showToast}
      />

      <EditTrackSheet
        open={editTrack !== null}
        onClose={() => setEditTrack(null)}
        t={t}
        lang={lang}
        track={editTrack}
        adminMode={editAdminMode}
        onSaved={handleTrackMetaSaved}
        onToast={showToast}
      />

      <LyricsModal
        open={lyricsTrack !== null}
        track={lyricsTrack}
        t={t}
        onClose={() => setLyricsTrack(null)}
        onToast={showToast}
      />

      <ConfirmDialog
        open={confirmTrack !== null}
        title={confirmAdmin ? t('adminDeleteConfirmTitle') : t('confirmDeleteTitle')}
        desc={confirmAdmin ? t('adminDeleteConfirmDesc') : t('confirmDeleteDesc')}
        badge={confirmAdmin ? t('adminBadge') : undefined}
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
        canShareTrack={isShareableTrack(currentTrack)}
        onShare={() => void handleShare()}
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
