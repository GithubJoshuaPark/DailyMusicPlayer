import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PlaybackRate, RepeatMode, Track } from '../types/dmp';
import { mediaCacheKey, peekCachedMediaUrl, prefetchTrackMedia } from '../lib/mediaCache';

/**
 * useMusicPlayer — 오디오/비디오 미디어 한 요소를 다루는 뮤직 플레이어 상태 머신
 *
 *  - 재생/일시정지 · 이전/다음 트랙 · 시크 · 반복 모드(off → one → all) · 재생 속도(0.8× → 1× → 1.25×)
 *  - 트랙에 `videoSrc` 가 있으면 자켓 ↔ 영상 모드 전환(같은 재생 위치·속도·재생 상태를 이어 간다)
 *  - 미디어 요소는 App 이 렌더한다(`mediaRef` 를 `<audio>` 또는 `<video>` 에 연결).
 *  - 재생 실패는 콘솔 에러 대신 `errorKey`(i18n 키)로만 남긴다.
 *
 * PR #7 — iOS Safari 연속·반복 재생 `NotAllowedError` 근본 수정:
 *  - 트랙 전환(`goTo`)과 `ended` 처리(`repeat one` · 다음 곡 · `repeat all`)에서 `el.src` 교체와
 *    `el.play()` 를 **현재 이벤트 핸들러 안에서 동기적으로** 실행한다(사용자 제스처 컨텍스트 유지).
 *  - 캐시된 Object URL(`mediaCache`)이 있으면 즉시 메모리에서 0초대 전환.
 *  - `useEffect([mediaKey])` 는 비동기 지연/영상 토글 등 `pendingAutoplayRef` 가 남은 경우의 안전 폴백으로만
 *    쓰고, `<audio>` 의 `src` 도 이 훅이 직접 관리한다(항상 마운트된 같은 요소를 끝까지 유지).
 *  - 현재 트랙이 재생/선택되면 다음 트랙을 조용히 프리페치한다.
 */

export const PLAYBACK_RATES: PlaybackRate[] = [0.8, 1, 1.25];
export const REPEAT_ORDER: RepeatMode[] = ['off', 'one', 'all'];

/** 트랙의 오디오 주소 — 캐시 Object URL 이 준비돼 있으면 우선(동기 전환용) */
function resolveAudioSrc(track: Track | null | undefined): string {
  if (!track) return '';
  const cached = peekCachedMediaUrl(mediaCacheKey(track, 'audio'));
  return cached || track.audioSrc || '';
}

function trackWantsVideoEl(track: Track | null | undefined): boolean {
  return !!track && track.mediaType === 'video' && !!track.videoSrc;
}

export interface MusicPlayerApi {
  track: Track | null;
  index: number;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  repeat: RepeatMode;
  rate: PlaybackRate;
  /** 사용자가 영상 모드를 골랐고 트랙에 영상이 있는가 */
  usingVideo: boolean;
  canUseVideo: boolean;
  errorKey: string;
  mediaRef: (el: HTMLMediaElement | null) => void;
  play: () => void;
  pause: () => void;
  togglePlay: () => void;
  next: () => void;
  prev: () => void;
  seek: (sec: number) => void;
  /** 트랙 선택 — autoplay=false 면 선택만 하고 재생은 하지 않는다(업로드 직후 자동 선택 등) */
  selectTrack: (index: number, autoplay?: boolean) => void;
  cycleRepeat: () => RepeatMode;
  cycleRate: () => PlaybackRate;
  toggleVideoMode: () => void;
}

export function useMusicPlayer(tracks: Track[]): MusicPlayerApi {
  const [index, setIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const [rate, setRate] = useState<PlaybackRate>(1);
  const [videoMode, setVideoMode] = useState(false);
  const [errorKey, setErrorKey] = useState('');

  const mediaElRef = useRef<HTMLMediaElement | null>(null);
  const pendingAutoplayRef = useRef(false);
  const pendingSeekRef = useRef<number | null>(null);
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const indexRef = useRef(index);
  indexRef.current = index;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const repeatRef = useRef(repeat);
  repeatRef.current = repeat;
  const rateRef = useRef<PlaybackRate>(rate);
  rateRef.current = rate;
  const durationRef = useRef(duration);
  durationRef.current = duration;
  const handleEndedRef = useRef<() => void>(() => {});

  const track = tracks[index] ?? null;
  const canUseVideo = !!track?.videoSrc;
  const usingVideo = videoMode && canUseVideo;
  // 미디어 주소까지 키에 넣는다 — 비공개 트랙의 인증 object URL 이 늦게 붙어도 리스너를 다시 연결한다.
  const mediaSrc = track ? (usingVideo ? track.videoSrc ?? '' : track.audioSrc ?? '') : '';
  const mediaKey = track ? `${track.source}:${track.id}|${usingVideo ? 'video' : 'audio'}|${mediaSrc}` : 'none';

  /** play() 거부 처리 — AbortError(빠른 전환으로 중단)는 무시, NotAllowedError 는 차단 안내 */
  const onPlayError = useCallback((e: unknown) => {
    const name = (e as { name?: string } | null)?.name ?? '';
    if (name === 'AbortError') return;
    setIsPlaying(false);
    setErrorKey(name === 'NotAllowedError' ? 'playbackBlocked' : 'playerError');
  }, []);

  const safePlay = useCallback(
    (el: HTMLMediaElement | null): void => {
      if (!el) return;
      try {
        const p = el.play();
        if (p && typeof p.catch === 'function') p.catch(onPlayError);
      } catch (e) {
        onPlayError(e);
      }
    },
    [onPlayError]
  );

  // 트랙 목록이 바뀌어 인덱스가 범위를 벗어나면 첫 트랙으로
  useEffect(() => {
    if (!tracks.length) return;
    setIndex((i) => (i >= tracks.length ? 0 : i));
  }, [tracks]);

  // 트랙이 바뀌면 시간·길이 초기화 (모드가 바뀔 때는 mediaKey 효과가 이어서 처리)
  // 영상 트랙(mediaType === 'video')은 처음부터 영상 스테이지로 보여 준다.
  useEffect(() => {
    setCurrentTime(0);
    setDuration(track?.durationSec ?? 0);
    setErrorKey('');
    setVideoMode(trackWantsVideoEl(track));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.id, canUseVideo]);

  // 선택된 트랙의 다음 곡을 조용히 프리페치 (IndexedDB 캐시 — 실패는 조용히 무시)
  useEffect(() => {
    const list = tracksRef.current;
    if (!list.length) return;
    const nextTrack = list[(index + 1) % list.length];
    prefetchTrackMedia(nextTrack);
  }, [index, tracks]);

  const play = useCallback(() => {
    safePlay(mediaElRef.current);
  }, [safePlay]);

  const pause = useCallback(() => {
    const el = mediaElRef.current;
    if (el) el.pause();
    setIsPlaying(false);
  }, []);

  const togglePlay = useCallback(() => {
    if (isPlayingRef.current) pause();
    else play();
  }, [pause, play]);

  const seek = useCallback((sec: number) => {
    const el = mediaElRef.current;
    if (!el) return;
    const max = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : durationRef.current;
    const t = Math.max(0, Math.min(max > 0 ? max : sec, sec));
    try {
      el.currentTime = t;
    } catch {
      /* ignore */
    }
    setCurrentTime(t);
  }, []);

  const prefetchAfter = useCallback((fromIndex: number): void => {
    const list = tracksRef.current;
    if (!list.length) return;
    prefetchTrackMedia(list[(fromIndex + 1) % list.length]);
  }, []);

  /**
   * 트랙 이동 — autoplay=true 면 **지금 이 핸들러 안에서 동기적으로** `el.src` 교체 + `el.play()`.
   * (iOS Safari 는 useEffect 안의 비동기 play() 를 사용자 제스처 밖으로 보고 NotAllowedError 를 낸다)
   */
  const goTo = useCallback(
    (nextIndex: number, autoplay = true) => {
      const list = tracksRef.current;
      if (!list.length) return;
      const target = ((nextIndex % list.length) + list.length) % list.length;
      const el = mediaElRef.current;

      if (target === indexRef.current) {
        if (!autoplay) {
          pendingAutoplayRef.current = false;
          return;
        }
        // 같은 트랙 — 처음부터 다시 재생. pendingAutoplayRef 중복 세팅 제거(play() 는 여기서 한 번만)
        pendingAutoplayRef.current = false;
        setCurrentTime(0);
        if (el) {
          if (!el.getAttribute('src')) {
            // 비공개 트랙 해석 중 등 아직 src 가 없다 — 준비되면 useEffect 가 이어서 재생
            pendingAutoplayRef.current = true;
            prefetchAfter(target);
            return;
          }
          try {
            el.currentTime = 0;
          } catch {
            /* ignore */
          }
          safePlay(el);
        }
        prefetchAfter(target);
        return;
      }

      const nextTrack = list[target];
      indexRef.current = target;
      setIndex(target);
      setCurrentTime(0);
      setDuration(nextTrack.durationSec ?? 0);
      setVideoMode(trackWantsVideoEl(nextTrack));
      prefetchAfter(target);

      if (!autoplay) {
        pendingAutoplayRef.current = false;
        return;
      }

      // 다음 트랙이 <video> 스테이지로 갈아끼워지는 영상 트랙이면 요소가 바뀌므로 바인딩 효과로 미룬다.
      const canPlayInPlace = !!el && el.tagName === 'AUDIO' && !trackWantsVideoEl(nextTrack);
      if (!canPlayInPlace || !el) {
        pendingAutoplayRef.current = true;
        return;
      }

      const desired = resolveAudioSrc(nextTrack);
      pendingAutoplayRef.current = false;
      if (!desired) {
        // 비공개 트랙 blob 이 아직 없다 — mediaKey 효과가 준비되는 대로 재생
        pendingAutoplayRef.current = true;
        return;
      }
      try {
        if (el.getAttribute('src') !== desired) el.src = desired;
        el.playbackRate = rateRef.current;
      } catch {
        /* ignore */
      }
      try {
        el.currentTime = 0;
      } catch {
        /* ignore */
      }
      safePlay(el);
    },
    [prefetchAfter, safePlay]
  );

  const next = useCallback(() => goTo(indexRef.current + 1), [goTo]);

  const prev = useCallback(() => {
    if (durationRef.current > 0 && (mediaElRef.current?.currentTime ?? 0) > 3) {
      seek(0);
      return;
    }
    goTo(indexRef.current - 1);
  }, [goTo, seek]);

  const selectTrack = useCallback((i: number, autoplay = true) => goTo(i, autoplay), [goTo]);

  const cycleRepeat = useCallback((): RepeatMode => {
    const cur = REPEAT_ORDER.indexOf(repeatRef.current);
    const nextMode = REPEAT_ORDER[(cur + 1) % REPEAT_ORDER.length];
    repeatRef.current = nextMode;
    setRepeat(nextMode);
    return nextMode;
  }, []);

  const cycleRate = useCallback((): PlaybackRate => {
    const cur = PLAYBACK_RATES.indexOf(rateRef.current);
    const nextRate = PLAYBACK_RATES[(cur + 1) % PLAYBACK_RATES.length];
    rateRef.current = nextRate;
    setRate(nextRate);
    const el = mediaElRef.current;
    if (el) {
      try {
        el.playbackRate = nextRate;
      } catch {
        /* ignore */
      }
    }
    return nextRate;
  }, []);

  const toggleVideoMode = useCallback(() => {
    const t = tracksRef.current[indexRef.current];
    if (!t?.videoSrc) return;
    const el = mediaElRef.current;
    pendingSeekRef.current = el ? el.currentTime : null;
    pendingAutoplayRef.current = isPlayingRef.current;
    setVideoMode((v) => !v);
  }, []);

  // ended — repeat one · 다음 곡 · repeat all 모두 **이 이벤트 안에서 동기적으로** 다음 재생을 시작한다.
  handleEndedRef.current = () => {
    const list = tracksRef.current;
    const i = indexRef.current;
    const el = mediaElRef.current;
    const mode = repeatRef.current;
    if (mode === 'one') {
      if (el) {
        try {
          el.currentTime = 0;
        } catch {
          /* ignore */
        }
        setCurrentTime(0);
        safePlay(el);
      }
      return;
    }
    if (i < list.length - 1) {
      goTo(i + 1, true);
      return;
    }
    if (mode === 'all' && list.length > 0) {
      goTo(0, true);
      return;
    }
    setIsPlaying(false);
    setCurrentTime(el && Number.isFinite(el.duration) ? el.duration : 0);
  };

  // 미디어 요소 바인딩 — mediaKey(트랙 · 오디오/비디오 모드)가 바뀔 때마다 다시 연결
  useEffect(() => {
    const el = mediaElRef.current;
    if (!el || !track) return undefined;
    el.playbackRate = rateRef.current;

    // src 는 이 훅이 직접 관리한다 — React 재렌더가 src 를 다시 세팅해 재로딩(재생 끊김)하는 것을 막는다.
    // 같은 트랙 · 같은 모드에서 로딩만 다시 하지 않도록 현재 src 속성과 비교한다.
    if (usingVideo) {
      const vSrc = track.videoSrc ?? '';
      if (vSrc && el.getAttribute('src') !== vSrc) {
        try {
          el.src = vSrc;
        } catch {
          /* ignore */
        }
      }
    } else {
      const aSrc = resolveAudioSrc(track);
      if (!aSrc) {
        if (el.getAttribute('src')) {
          try {
            el.removeAttribute('src');
            el.load();
          } catch {
            /* ignore */
          }
        }
      } else if (el.getAttribute('src') !== aSrc) {
        try {
          el.src = aSrc;
        } catch {
          /* ignore */
        }
      }
    }

    const onTime = (): void => setCurrentTime(el.currentTime);
    const onMeta = (): void => {
      const cur = tracksRef.current[indexRef.current];
      const d = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : (cur?.durationSec ?? 0);
      setDuration(d);
    };
    const onPlay = (): void => {
      setIsPlaying(true);
      setErrorKey('');
      // 재생 시작 — 다음 곡을 조용히 프리페치
      prefetchAfter(indexRef.current);
    };
    const onPause = (): void => setIsPlaying(false);
    const onEnded = (): void => handleEndedRef.current();
    const onError = (): void => {
      setIsPlaying(false);
      setErrorKey('playerError');
    };

    el.addEventListener('timeupdate', onTime);
    el.addEventListener('seeked', onTime);
    el.addEventListener('loadedmetadata', onMeta);
    el.addEventListener('durationchange', onMeta);
    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    el.addEventListener('ended', onEnded);
    el.addEventListener('error', onError);

    if (el.readyState >= 1) onMeta();

    const pendingSeek = pendingSeekRef.current;
    if (pendingSeek !== null) {
      pendingSeekRef.current = null;
      try {
        el.currentTime = pendingSeek;
      } catch {
        /* ignore */
      }
    }

    // 안전 폴백 — 비동기 지연(비공개 트랙 해석) · 영상 모드 전환 등 남아 있는 경우에만 재생
    if (pendingAutoplayRef.current) {
      pendingAutoplayRef.current = false;
      safePlay(el);
    }

    return () => {
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('seeked', onTime);
      el.removeEventListener('loadedmetadata', onMeta);
      el.removeEventListener('durationchange', onMeta);
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('ended', onEnded);
      el.removeEventListener('error', onError);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaKey]);

  const mediaRef = useCallback((el: HTMLMediaElement | null) => {
    mediaElRef.current = el;
  }, []);

  return useMemo(
    () => ({
      track,
      index,
      isPlaying,
      currentTime,
      duration,
      repeat,
      rate,
      usingVideo,
      canUseVideo,
      errorKey,
      mediaRef,
      play,
      pause,
      togglePlay,
      next,
      prev,
      seek,
      selectTrack,
      cycleRepeat,
      cycleRate,
      toggleVideoMode,
    }),
    [track, index, isPlaying, currentTime, duration, repeat, rate, usingVideo, canUseVideo, errorKey, mediaRef, play, pause, togglePlay, next, prev, seek, selectTrack, cycleRepeat, cycleRate, toggleVideoMode]
  );
}
