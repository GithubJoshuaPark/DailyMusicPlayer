import { useEffect, useState } from 'react';
import { parseLrc } from '../lib/lrc';
import { fetchAndCacheLrc, mediaCacheKey, peekCachedLrcText } from '../lib/mediaCache';
import type { ParsedLrc, Track } from '../types/dmp';

const lrcCache = new Map<string, ParsedLrc>();
const EMPTY: ParsedLrc = { meta: {}, lines: [] };

/**
 * useLyrics — 트랙의 LRC 를 읽어 파싱한다.
 *  - `lrcText`(인라인 문자열)가 있으면 즉시 파싱
 *  - `lrcUrl`(파일 URL)이면 PR #9 IndexedDB 캐시(`dmp_media_cache_v1` · kind `lrc`) →
 *    메모리 캐시 순으로 먼저 보고, 없을 때만 fetch 후 `text/plain; charset=utf-8` Blob 으로 저장
 *  - 캐시 히트 시 네트워크 재요청 0회로 즉시 가사 표시 · 오프라인/실패는 빈 가사 폴백
 */
export function useLyrics(track: Track | null): ParsedLrc {
  const [lrc, setLrc] = useState<ParsedLrc>(EMPTY);

  useEffect(() => {
    let alive = true;
    if (!track) {
      setLrc(EMPTY);
      return undefined;
    }
    if (track.lrcText) {
      setLrc(parseLrc(track.lrcText));
      return undefined;
    }
    if (!track.lrcUrl) {
      setLrc(EMPTY);
      return undefined;
    }
    /* P0-② — 메모리 캐시 키도 URL 단독이 아니라 revision 포함 mediaCacheKey 기반(IndexedDB 키와 정합) */
    const key = mediaCacheKey(track, 'lrc');
    const cached = lrcCache.get(key);
    if (cached) {
      setLrc(cached);
      return undefined;
    }
    const memText = peekCachedLrcText(key);
    if (memText) {
      const parsed = parseLrc(memText);
      lrcCache.set(key, parsed);
      setLrc(parsed);
      return undefined;
    }
    void fetchAndCacheLrc(track)
      .then((text) => {
        if (text == null) return null;
        const parsed = parseLrc(text);
        lrcCache.set(key, parsed);
        return parsed;
      })
      .then((parsed) => {
        if (alive) setLrc(parsed ?? EMPTY);
      })
      .catch(() => {
        if (alive) setLrc(EMPTY);
      });
    return () => {
      alive = false;
    };
  }, [track]);

  return lrc;
}
