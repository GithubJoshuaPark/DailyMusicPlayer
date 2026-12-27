import type { LyricLine, ParsedLrc } from '../types/dmp';

/**
 * `.lrc` / `.txt` 가사 파싱 + 싱크 가사 유틸
 *
 *  - `[mm:ss.xx]`, `[mm:ss.xxx]`, `[mm:ss]`, `[hh:mm:ss.xx]` 타임태그를 모두 읽는다.
 *  - 한 줄에 타임태그가 여러 개(`[00:12.30][01:30.00]후렴`)면 각각 별도 줄로 펼친다.
 *  - `[ti:제목]` · `[ar:가수]` · `[al:앨범]` · `[length:02:32]` 같은 메타 태그는 meta 로 모은다.
 *  - 시간순 정렬 · 앞뒤 공백 제거 · 빈 가사 줄은 버린다.
 *  - 타임태그가 하나도 없는 일반 텍스트 `.txt` 가사도 빈 화면이 되지 않도록, 메타 태그·빈 줄을 뺀
 *    각 줄을 `time: 0` · `plain: true` 로 돌려준다(싱크 하이라이트 없이 전체 줄 표시).
 */

const TIME_TAG_RE = /\[(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const META_TAG_RE = /^\[([a-zA-Z#]+):(.*)\]$/;

function fractionToSeconds(frac: string | undefined): number {
  if (!frac) return 0;
  if (frac.length === 1) return Number(frac) / 10;
  if (frac.length === 2) return Number(frac) / 100;
  return Number(frac) / 1000;
}

export function parseLrc(source: string): ParsedLrc {
  const meta: Record<string, string> = {};
  const lines: LyricLine[] = [];
  const plainLines: string[] = [];
  if (!source) return { meta, lines };

  const rawLines = source.replace(/^\uFEFF/, '').split(/\r?\n/);
  for (const raw of rawLines) {
    const line = raw.trim();
    if (!line) continue;

    // 메타 태그 — 타임태그가 없을 때만
    const metaMatch = META_TAG_RE.exec(line);
    if (metaMatch && !/^\d/.test(metaMatch[1])) {
      meta[metaMatch[1].toLowerCase()] = metaMatch[2].trim();
      continue;
    }

    // 타임태그가 앞에서부터 이어지는 만큼 모두 읽는다
    const times: number[] = [];
    TIME_TAG_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    let lastEnd = 0;
    while ((m = TIME_TAG_RE.exec(line))) {
      if (m.index !== lastEnd) break; // 타임태그는 줄 앞부분에만 온다
      lastEnd = m.index + m[0].length;
      times.push(Number(m[1]) * 60 + Number(m[2]) + fractionToSeconds(m[3]));
      TIME_TAG_RE.lastIndex = lastEnd;
    }
    if (!times.length) {
      plainLines.push(line);
      continue;
    }

    const text = line.slice(lastEnd).trim();
    if (!text) continue;

    for (const time of times) {
      lines.push({ time, text });
    }
  }

  // 타임태그가 하나도 없는 일반 텍스트 가사(.txt) — 줄 그대로 싱크 없이 폴백
  if (!lines.length && plainLines.length) {
    return { meta, lines: plainLines.map((text) => ({ time: 0, text })), plain: true };
  }

  lines.sort((a, b) => a.time - b.time);
  return { meta, lines };
}

/** 현재 시각(초)에 활성인 가사 줄 인덱스 — 첫 줄 전이면 -1 */
export function findActiveLineIndex(lines: LyricLine[], timeSec: number): number {
  if (!lines.length) return -1;
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= timeSec + 0.05) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

/** 초 → `m:ss` (시간 표시용 · 1시간 이상이면 `h:mm:ss`) */
export function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** `[length:02:32]` 같은 LRC 길이 문자열 → 초 */
export function parseLengthTag(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parts = value.trim().split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n)) || parts.length < 2 || parts.length > 3) return undefined;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}
