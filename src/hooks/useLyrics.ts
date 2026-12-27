import { useEffect, useState } from 'react';
import { parseLrc } from '../lib/lrc';
import type { ParsedLrc, Track } from '../types/dmp';

const lrcCache = new Map<string, ParsedLrc>();
const EMPTY: ParsedLrc = { meta: {}, lines: [] };

/**
 * useLyrics — 트랙의 LRC 를 읽어 파싱한다.
 *  - `lrcText`(문자열)가 있으면 즉시 파싱
 *  - `lrcUrl`(파일 URL)이면 fetch 후 파싱(같은 URL 은 메모리 캐시)
 *  - 없거나 실패하면 빈 가사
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
    const cached = lrcCache.get(track.lrcUrl);
    if (cached) {
      setLrc(cached);
      return undefined;
    }
    const url = track.lrcUrl;
    fetch(url, { cache: 'no-cache' })
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error(`lrc ${res.status}`))))
      .then((text) => {
        const parsed = parseLrc(text);
        lrcCache.set(url, parsed);
        if (alive) setLrc(parsed);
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
