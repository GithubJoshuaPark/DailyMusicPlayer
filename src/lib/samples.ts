import type { Track } from '../types/dmp';

/**
 * 로컬 샘플 트랙 — 첫 실행 즉시 재생되는 기본 트랙 (Firestore `tracks` 를 못 읽어도 이 트랙으로 완벽 폴백)
 *
 * 《건너온 아침》 v4 (John 5:24 · 2026-12-27 · 2분 32초)
 *  - MP3   : public/samples/audio/john5-24-v4.mp3      (192 kbps · 3.5 MB)
 *  - 자켓  : public/samples/jackets/john5-24-v4.webp   (1024×1024 · 36 KB — PNG 원본을 WebP 로 가볍게 변환)
 *  - 가사  : public/samples/lyrics/john5-24-v4.lrc     (실시간 싱크 LRC)
 */

const BASE = import.meta.env.BASE_URL; // '/DailyMusicPlayer/' (빌드) · '/' (dev)

function withBase(path: string): string {
  return `${BASE}${path.replace(/^\//, '')}`;
}

export const SAMPLE_TRACKS: Track[] = [
  {
    id: 'sample-john5-24-v4',
    title: '건너온 아침',
    artist: '몽글',
    album: 'John 5:24',
    audioSrc: withBase('samples/audio/john5-24-v4.mp3'),
    jacketSrc: withBase('samples/jackets/john5-24-v4.webp'),
    lrcUrl: withBase('samples/lyrics/john5-24-v4.lrc'),
    durationSec: 152.568,
    source: 'sample',
    /* PR #12 — john5-24-v4.webp WCAG 상대 휘도 실측 0.7748 (>= 0.45) → 밝은 자켓 */
    isDark: false,
  },
];

export const SAMPLE_LRC_URL = withBase('samples/lyrics/john5-24-v4.lrc');
