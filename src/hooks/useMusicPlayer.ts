import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PlaybackRate, RepeatMode, Track } from '../types/dmp';

/**
 * useMusicPlayer — 오디오/비디오 미디어 한 요소를 다루는 뮤직 플레이어 상태 머신
 *
 *  - 재생/일시정지 · 이전/다음 트랙 · 시크 · 반복 모드(off → one → all) · 재생 속도(0.8× → 1× → 1.25×)
 *  - 트랙에 `videoSrc` 가 있으면 자켓 ↔ 영상 모드 전환(같은 재생 위치·속도·재생 상태를 이어 간다)
 *  - 미디어 요소는 App 이 렌더한다(`mediaRef` 를 `<audio>` 또는 `<video>` 에 연결).
 *  - 재생 실패는 콘솔 에러 대신 `errorKey`(i18n 키)로만 남긴다.
 */

export const PLAYBACK_RATES: PlaybackRate[] = [0.8, 1, 1.25];
export const REPEAT_ORDER: RepeatMode[] = ['off', 'one', 'all'];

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

  const track = tracks[index] ?? null;
  const canUseVideo = !!track?.videoSrc;
  const usingVideo = videoMode && canUseVideo;
  // 미디어 주소까지 키에 넣는다 — 비공개 트랙의 인증 object URL 이 늦게 붙어도 리스너를 다시 연결한다.
  const mediaSrc = track ? (usingVideo ? track.videoSrc ?? '' : track.audioSrc ?? '') : '';
  const mediaKey = track ? `${track.source}:${track.id}|${usingVideo ? 'video' : 'audio'}|${mediaSrc}` : 'none';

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
    setVideoMode(!!track && track.mediaType === 'video' && !!track.videoSrc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.id, canUseVideo]);

  const handleEndedRef = useRef<() => void>(() => {});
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
        const p = el.play();
        if (p && typeof p.catch === 'function') p.catch(() => setIsPlaying(false));
      }
      return;
    }
    if (i < list.length - 1) {
      pendingAutoplayRef.current = true;
      setIndex(i + 1);
      return;
    }
    if (mode === 'all' && list.length > 0) {
      pendingAutoplayRef.current = true;
      setIndex(0);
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

    const onTime = (): void => setCurrentTime(el.currentTime);
    const onMeta = (): void => {
      const d = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : (track.durationSec ?? 0);
      setDuration(d);
    };
    const onPlay = (): void => {
      setIsPlaying(true);
      setErrorKey('');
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

    if (pendingAutoplayRef.current) {
      pendingAutoplayRef.current = false;
      const p = el.play();
      if (p && typeof p.catch === 'function') {
        p.catch((e: unknown) => {
          const name = (e as { name?: string } | null)?.name ?? '';
          setIsPlaying(false);
          setErrorKey(name === 'NotAllowedError' ? 'playbackBlocked' : 'playerError');
        });
      }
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

  const play = useCallback(() => {
    const el = mediaElRef.current;
    if (!el) return;
    const p = el.play();
    if (p && typeof p.catch === 'function') {
      p.catch((e: unknown) => {
        const name = (e as { name?: string } | null)?.name ?? '';
        setIsPlaying(false);
        setErrorKey(name === 'NotAllowedError' ? 'playbackBlocked' : 'playerError');
      });
    }
  }, []);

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

  const goTo = useCallback(
    (nextIndex: number, autoplay = true) => {
      const list = tracksRef.current;
      if (!list.length) return;
      const target = ((nextIndex % list.length) + list.length) % list.length;
      if (target === indexRef.current) {
        if (!autoplay) {
          pendingAutoplayRef.current = false;
          return;
        }
        // 같은 트랙 — 처음부터 다시 재생
        pendingAutoplayRef.current = true;
        const el = mediaElRef.current;
        if (el) {
          try {
            el.currentTime = 0;
          } catch {
            /* ignore */
          }
          setCurrentTime(0);
          play();
        }
        return;
      }
      pendingAutoplayRef.current = autoplay;
      setIndex(target);
    },
    [play]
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
