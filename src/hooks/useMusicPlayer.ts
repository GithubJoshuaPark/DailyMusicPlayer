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
 *
 * PR #11 — 전체 반복(`repeat all`) 복귀 시 iOS Safari `blob:` 재생 거부(`MEDIA_ERR_SRC_NOT_SUPPORTED`) 대응:
 *  - 공개 http(s) 트랙은 온라인일 때 원본 HTTPS(`track.audioSrc`)를 우선 반환한다(IndexedDB `blob:` 캐시는
 *    `navigator.onLine === false` 오프라인일 때만 우선). 비공개 트랙(빈 값 · `blob:` · firestore private)은 기존 그대로.
 *  - `error` / `play()` 거부(`onPlayError`) 시 현재 src 가 `blob:` 이고 원본이 http(s) 면 원본 HTTPS 로 **1회 자동 폴백**
 *    (`fallbackTriedRef` 로 무한 루프 방지 · 오디오뿐 아니라 `usingVideo` 의 `videoSrc` 도 동일 원칙).
 *  - 오류 상태에서 ▶(`play()`)를 다시 누르면 `errorKey` 를 지우고 `blob:` 이면 원본 주소로 교체 → `load()` → `play()` 로 복구.
 *  - `prefetchTrackMedia`(오디오·자켓·lrc IndexedDB 캐시)는 그대로 유지(오프라인 재생 보존).
 *
 * PR #26 — 양방향(`+1` · `-1`) 프리페치:
 *  - 큐 길이가 2곡 이상이면 다음 곡(`+1`)과 이전 곡(`-1`)을 함께 선로딩한다(`prefetchAround`).
 *  - 첫 로드(선택된 트랙 효과) · `goTo` · `play` 모두 같은 `prefetchAround` 규칙을 쓴다.
 *  - 큐가 2곡이면 `next` 와 `prev` 가 같은 곡이므로 중복 호출 1회만 한다.
 */

export const PLAYBACK_RATES: PlaybackRate[] = [0.8, 1, 1.25];
export const REPEAT_ORDER: RepeatMode[] = ['off', 'one', 'all'];

/** `blob:` URL 인지 */
function isBlobUrl(url: string | null | undefined): boolean {
  return !!url && /^blob:/i.test(url);
}

/**
 * http(s) 주소 판정 — 절대 URL 이면 그대로, 상대 경로(샘플 트랙 `/DailyMusicPlayer/samples/...`)는
 * 같은 출처 `location` 기준으로 절대화해 http(s) 면 그 절대 주소를 돌려준다. `blob:` · `data:` · 빈 값은 ''.
 */
function toHttpUrl(url: string | null | undefined): string {
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  if (/^(blob:|data:)/i.test(url)) return '';
  try {
    const base = typeof location !== 'undefined' ? location.href : undefined;
    const abs = new URL(url, base).href;
    return /^https?:\/\//i.test(abs) ? abs : '';
  } catch {
    return '';
  }
}

/** 비공개 트랙 — 빈 값 · 인증 `blob:` · firestore `visibility: 'private'` */
function isPrivateTrack(track: Track): boolean {
  return !track.audioSrc || isBlobUrl(track.audioSrc) || (track.source === 'firestore' && track.visibility === 'private');
}

/**
 * 트랙의 오디오 주소 (PR #11)
 *  - 비공개 트랙: 기존처럼 캐시 Object URL → `track.audioSrc`.
 *  - 공개 http(s) 트랙: 온라인일 때는 **원본 HTTPS 우선**(iOS Safari Byte-Range 스트리밍 · seek · 연속 반복 안정),
 *    오프라인(`navigator.onLine === false`)일 때만 IndexedDB `blob:` 캐시 우선.
 */
function resolveAudioSrc(track: Track | null | undefined): string {
  if (!track) return '';
  const cached = peekCachedMediaUrl(mediaCacheKey(track, 'audio'));
  if (isPrivateTrack(track)) return cached || track.audioSrc || '';
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (offline) return cached || track.audioSrc || '';
  if (toHttpUrl(track.audioSrc)) return track.audioSrc;
  return cached || track.audioSrc || '';
}

/** 폴백 시도 기록 키 — 같은 트랙 · 같은 모드(오디오/영상)에서 한 번만 */
function fallbackKeyOf(track: Track, video: boolean): string {
  return `${track.source}:${track.id}|${video ? 'video' : 'audio'}`;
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
  /** PR #12 — `ended`(finished) 이벤트 횟수 — 곡 종료 후 동적 테마 재적용 트리거 */
  endedCount: number;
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
  /** PR #12 — ended(finished) 횟수 */
  const [endedCount, setEndedCount] = useState(0);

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
  /** PR #11 — `blob:` 실패 → 원본 http(s) 자동 폴백을 이미 시도한 트랙 키(무한 루프 방지) */
  const fallbackTriedRef = useRef('');
  /** errorKey 최신값(play() 재재생 복구 판정용) */
  const errorKeyRef = useRef(errorKey);
  errorKeyRef.current = errorKey;
  /** safePlay 순환 참조(blobFallback → safePlay → onPlayError → blobFallback) 분리용 */
  const safePlayRef = useRef<(el: HTMLMediaElement | null) => void>(() => {});

  const track = tracks[index] ?? null;
  const canUseVideo = !!track?.videoSrc;
  const usingVideo = videoMode && canUseVideo;
  const usingVideoRef = useRef(usingVideo);
  usingVideoRef.current = usingVideo;
  // 미디어 주소까지 키에 넣는다 — 비공개 트랙의 인증 object URL 이 늦게 붙어도 리스너를 다시 연결한다.
  const mediaSrc = track ? (usingVideo ? track.videoSrc ?? '' : track.audioSrc ?? '') : '';
  const mediaKey = track ? `${track.source}:${track.id}|${usingVideo ? 'video' : 'audio'}|${mediaSrc}` : 'none';

  /**
   * PR #11 — `blob:` 재생 실패 시 원본 http(s) 주소로 **1회** 자동 폴백.
   *  - 현재 미디어 src(`getAttribute('src')` 또는 `currentSrc`)가 `blob:` 이고,
   *    현재 트랙의 원본 주소(오디오 `audioSrc` · 영상 모드면 `videoSrc`)가 http(s) 일 때만.
   *  - 같은 트랙 · 같은 모드에서 이미 시도했으면 false(무한 루프 방지 `fallbackTriedRef`).
   *  - `el.src = 원본` → `el.load()` → `el.playbackRate = rateRef.current` → `safePlay(el)` · errorKey 유지 안 함.
   */
  const tryBlobFallback = useCallback((el: HTMLMediaElement | null): boolean => {
    if (!el) return false;
    const attrSrc = el.getAttribute('src') || '';
    const curSrc = el.currentSrc || '';
    if (!isBlobUrl(attrSrc) && !isBlobUrl(curSrc)) return false;
    const tr = tracksRef.current[indexRef.current];
    if (!tr) return false;
    const video = usingVideoRef.current;
    const orig = toHttpUrl(video ? tr.videoSrc : tr.audioSrc);
    if (!orig) return false;
    const key = fallbackKeyOf(tr, video);
    if (fallbackTriedRef.current === key) return false;
    fallbackTriedRef.current = key;
    try {
      el.src = orig;
      el.load();
      el.playbackRate = rateRef.current;
    } catch {
      /* ignore */
    }
    setErrorKey('');
    safePlayRef.current(el);
    return true;
  }, []);

  /** play() 거부 처리 — AbortError(빠른 전환으로 중단)는 무시, blob: 소스는 원본 폴백, NotAllowedError 는 차단 안내 */
  const onPlayError = useCallback(
    (e: unknown) => {
      const name = (e as { name?: string } | null)?.name ?? '';
      if (name === 'AbortError') return;
      if (tryBlobFallback(mediaElRef.current)) return;
      setIsPlaying(false);
      setErrorKey(name === 'NotAllowedError' ? 'playbackBlocked' : 'playerError');
    },
    [tryBlobFallback]
  );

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
  safePlayRef.current = safePlay;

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
    // 트랙이 바뀌면 blob: → 원본 폴백 기록 초기화(다시 돌아왔을 때도 1회 폴백 가능)
    fallbackTriedRef.current = '';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.id, canUseVideo]);

  /**
   * PR #26 — 양방향 프리페치: 현재 인덱스 기준 다음(`+1`) · 이전(`-1`) 곡을 함께 선로딩한다.
   *  · 큐 길이 1이면 자기 자신 1곡만(기존과 동일), 2곡이면 `next` 와 `prev` 가 같은 곡이라 1회만 호출한다.
   *  · `prefetchTrackMedia` 자체가 메모리 캐시·진행 중 요청을 중복 제압하므로 여러 번 불려도 안전하다.
   */
  const prefetchAround = useCallback((fromIndex: number): void => {
    const list = tracksRef.current;
    if (!list.length) return;
    const nextTrack = list[(fromIndex + 1) % list.length];
    prefetchTrackMedia(nextTrack);
    if (list.length >= 2) {
      const prevTrack = list[(fromIndex - 1 + list.length) % list.length];
      if (prevTrack.id !== nextTrack.id || prevTrack.source !== nextTrack.source) {
        prefetchTrackMedia(prevTrack);
      }
    }
  }, []);

  // 선택된 트랙의 다음·이전 곡을 조용히 프리페치 (IndexedDB 캐시 — 실패는 조용히 무시)
  useEffect(() => {
    prefetchAround(index);
  }, [index, tracks, prefetchAround]);

  /**
   * 재생(▶) — PR #11: 오류 상태(`errorKey` 또는 `el.error`)에서 다시 누르면 자동 복구.
   *  - `setErrorKey('')` → 현재 src 가 `blob:` 이고 원본 http(s) 주소가 있으면 원본으로 교체(아니면 동일 src 유지)
   *  - src 가 아예 비었으면 재해석한 주소로 채운다 → (주소 교체 · `el.error` · src 없음일 때) `el.load()` → `el.playbackRate = rateRef.current` → `safePlay(el)`
   */
  const play = useCallback(() => {
    const el = mediaElRef.current;
    if (!el) return;
    if (errorKeyRef.current || el.error) {
      setErrorKey('');
      const tr = tracksRef.current[indexRef.current];
      const video = usingVideoRef.current;
      const attrSrc = el.getAttribute('src') || '';
      const curSrc = el.currentSrc || '';
      let nextSrc = attrSrc;
      if (!attrSrc) {
        nextSrc = video ? tr?.videoSrc ?? '' : resolveAudioSrc(tr);
      } else if (isBlobUrl(attrSrc) || isBlobUrl(curSrc)) {
        nextSrc = tr ? toHttpUrl(video ? tr.videoSrc : tr.audioSrc) : '';
      }
      try {
        if (nextSrc && nextSrc !== attrSrc) el.src = nextSrc;
        // 주소 교체 · 실제 미디어 오류(el.error) · src 없음 — 이때만 재로딩(playbackBlocked 는 위치를 유지한 채 재생만)
        if (nextSrc !== attrSrc || el.error || !attrSrc) el.load();
        el.playbackRate = rateRef.current;
      } catch {
        /* ignore */
      }
    }
    safePlay(el);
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
            prefetchAround(target);
            return;
          }
          try {
            el.currentTime = 0;
          } catch {
            /* ignore */
          }
          safePlay(el);
        }
        prefetchAround(target);
        return;
      }

      const nextTrack = list[target];
      indexRef.current = target;
      setIndex(target);
      setCurrentTime(0);
      setDuration(nextTrack.durationSec ?? 0);
      setVideoMode(trackWantsVideoEl(nextTrack));
      prefetchAround(target);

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
    [prefetchAround, safePlay]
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
    setEndedCount((n) => n + 1);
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
      // 재생 시작 — 다음·이전 곡을 조용히 프리페치(PR #26 양방향)
      prefetchAround(indexRef.current);
    };
    const onPause = (): void => setIsPlaying(false);
    const onEnded = (): void => handleEndedRef.current();
    const onError = (): void => {
      // PR #11 — blob: 소스 실패는 원본 HTTPS로 1회 자동 폴백(errorKey 유지 안 함), 아니면 오류 표시
      if (tryBlobFallback(el)) return;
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
      endedCount,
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
    [track, index, isPlaying, currentTime, duration, repeat, rate, usingVideo, canUseVideo, errorKey, endedCount, mediaRef, play, pause, togglePlay, next, prev, seek, selectTrack, cycleRepeat, cycleRate, toggleVideoMode]
  );
}
