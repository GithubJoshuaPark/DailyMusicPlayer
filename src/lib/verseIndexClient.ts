/**
 * verseIndexClient — PR #17 《Daily Bible Touch 60》 정본 `verse-index.json` 연동
 *
 *  · URL: https://dailybibletouch60.web.app/data/verse-index.json
 *  · 용도: 업로드 시트의 성구 참조 자동완성 · 팩 빠른 선택 · 부드러운 오타 경고(차단 없음).
 *  · 캐시: localStorage `dmp_verse_index_v1` — 응답 `version` 이 캐시와 같으면 캐시 유지, 다르면 갱신.
 *  · P1-⑨: 버전이 다를 때 축소(totalVerses · packs 감소)는 `console.warn` 후 정상 반영, 빈/손상(`totalVerses === 0`)은 기존 유효 캐시 유지.
 *  · 404 · 네트워크 실패 · 오프라인 · 타임아웃(5초) · 잘못된 JSON → 기존 캐시(있으면) 또는 `null` 로 **조용히 폴백**.
 *    인덱스가 없어도 업로드 폼은 기존 자유 입력 · `verseRefParser` 자동 프리필 그대로 동작하며 절대 막히지 않는다.
 *  · 이 파일은 예외를 던지지 않는다(모든 실패는 null/빈 배열).
 */

import { BIBLE_BOOKS, parseVerseRef } from './verseRefParser';

export interface VerseIndexPack {
  id: string;
  compactId: string;
  title: string;
  count: number;
}

export interface VerseIndexVerse {
  id: string;
  packId: string;
  packCode: string;
  order: number;
  verseKey: string;
  reference: string;
  englishReference: string;
}

export interface VerseIndex {
  version: string;
  totalVerses: number;
  packs: VerseIndexPack[];
  verses: VerseIndexVerse[];
}

export const VERSE_INDEX_URL = 'https://dailybibletouch60.web.app/data/verse-index.json';
export const VERSE_INDEX_CACHE_KEY = 'dmp_verse_index_v1';
const FETCH_TIMEOUT_MS = 5000;

let memoryIndex: VerseIndex | null = null;
let inflight: Promise<VerseIndex | null> | null = null;

function textOf(v: unknown): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return '';
}

/** 외부 JSON 검증 · 정규화 — 스키마가 어긋나면 null (조용히 폴백) */
export function normalizeVerseIndex(raw: unknown): VerseIndex | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const version = textOf(o.version).trim();
  if (!version || !Array.isArray(o.verses) || !o.verses.length) return null;

  const packs: VerseIndexPack[] = [];
  if (Array.isArray(o.packs)) {
    for (const p of o.packs) {
      if (!p || typeof p !== 'object') continue;
      const r = p as Record<string, unknown>;
      const id = textOf(r.id).trim();
      const compactId = textOf(r.compactId).trim() || id.replace(/-/g, '');
      const title = textOf(r.title).trim() || compactId || id;
      if (!id && !compactId) continue;
      const n = Number(r.count);
      packs.push({
        id: id || compactId,
        compactId: compactId || id,
        title,
        count: Number.isFinite(n) && n >= 0 ? n : 0,
      });
    }
  }

  const verses: VerseIndexVerse[] = [];
  for (const v of o.verses) {
    if (!v || typeof v !== 'object') continue;
    const r = v as Record<string, unknown>;
    const verseKey = textOf(r.verseKey).trim().toLowerCase();
    const reference = textOf(r.reference).trim();
    if (!verseKey || !reference) continue;
    const englishReference = textOf(r.englishReference).trim() || reference;
    const orderNum = Number(r.order);
    verses.push({
      id: textOf(r.id).trim() || `v_${verseKey}`,
      packId: textOf(r.packId).trim(),
      packCode: textOf(r.packCode).trim(),
      order: Number.isFinite(orderNum) ? orderNum : 0,
      verseKey,
      reference,
      englishReference,
    });
  }
  if (!verses.length) return null;

  const total = Number(o.totalVerses);
  return {
    version,
    totalVerses: Number.isFinite(total) && total > 0 ? total : verses.length,
    packs,
    verses,
  };
}

/** 동기 캐시 읽기 — 업로드 시트가 캐시 인덱스로 즉시 시작할 수 있게 */
export function readCachedVerseIndex(): VerseIndex | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(VERSE_INDEX_CACHE_KEY);
    if (!raw) return null;
    return normalizeVerseIndex(JSON.parse(raw));
  } catch {
    return null;
  }
}

function writeCachedVerseIndex(index: VerseIndex): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(VERSE_INDEX_CACHE_KEY, JSON.stringify(index));
  } catch {
    /* QuotaExceededError · 저장소 사용 불가 → 이번 세션 메모리만 */
  }
}

export function getLoadedVerseIndex(): VerseIndex | null {
  return memoryIndex;
}

/** 테스트 전용 — 모듈 메모리 캐시 초기화 */
export function resetVerseIndexForTests(): void {
  memoryIndex = null;
  inflight = null;
}

/**
 * 정본 인덱스 로드 — 메모리 캐시 → 네트워크(타임아웃 5초) → localStorage 캐시 → null.
 *  · 응답 version 이 캐시와 같으면 캐시 유지, 다르면 갱신한다.
 *  · 404 · 오프라인 · 타임아웃 · 잘못된 JSON 은 모두 기존 캐시 또는 null 로 조용히 폴백한다(throw 없음).
 */
export function loadVerseIndex(options: { force?: boolean } = {}): Promise<VerseIndex | null> {
  if (!options.force && memoryIndex) return Promise.resolve(memoryIndex);
  if (!options.force && inflight) return inflight;

  const run = (async (): Promise<VerseIndex | null> => {
    const cached = readCachedVerseIndex();
    try {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : null;
      try {
        const res = await fetch(VERSE_INDEX_URL, {
          cache: 'no-store',
          signal: controller ? controller.signal : undefined,
        });
        if (!res.ok) throw new Error(`verse-index ${res.status}`);
        const payload: unknown = await res.json();
        const fresh = normalizeVerseIndex(payload);
        if (!fresh) throw new Error('verse-index invalid');
        if (cached && cached.version === fresh.version) {
          memoryIndex = cached;
          return cached;
        }
        // P1-⑨ — 버전이 바뀐 원격 응답 안전 가드: 기존 캐시가 있을 때
        //  ① 명백히 손상된 빈 인덱스(totalVerses === 0 · 원격 선언값 ≤ 0)면 기존 유효 캐시를 유지한다.
        //  ② 구절 수 또는 packs 수가 기존 캐시보다 감소하면 경고 로그를 남기고, 정상 업데이트는 그대로 반영한다.
        if (cached) {
          const rawTotal =
            payload && typeof payload === 'object'
              ? Number((payload as Record<string, unknown>).totalVerses)
              : NaN;
          const declaredEmpty = Number.isFinite(rawTotal) && rawTotal <= 0;
          if (fresh.totalVerses === 0 || declaredEmpty) {
            console.warn(
              `[verseIndexClient] 빈/손상 verse-index 응답(version ${cached.version} → ${fresh.version}, totalVerses 0) — 기존 캐시 유지`
            );
            memoryIndex = cached;
            return cached;
          }
          if (fresh.totalVerses < cached.totalVerses || fresh.packs.length < cached.packs.length) {
            console.warn(
              `[verseIndexClient] verse-index 축소 감지(version ${cached.version} → ${fresh.version}): ` +
                `totalVerses ${cached.totalVerses} → ${fresh.totalVerses}, packs ${cached.packs.length} → ${fresh.packs.length}`
            );
          }
        }
        writeCachedVerseIndex(fresh);
        memoryIndex = fresh;
        return fresh;
      } finally {
        if (timer) clearTimeout(timer);
      }
    } catch {
      memoryIndex = cached;
      return cached;
    }
  })();

  inflight = run;
  void run.finally(() => {
    if (inflight === run) inflight = null;
  });
  return run;
}

/* ------------------------------------------------------------------ *
 * 검색 · 정본 매칭 (한글 · 영문 · verseKey · packCode)
 * ------------------------------------------------------------------ */

function compactText(input: string): string {
  return String(input || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s:._\-(),/·'"~]+/g, '');
}

/** 66권 별칭(한글 · 영문 약어/전체) → 책 key — 가장 긴 별칭부터 */
const ALIAS_COMPACT: Array<{ alias: string; key: string }> = (() => {
  const seen = new Set<string>();
  const list: Array<{ alias: string; key: string }> = [];
  for (const book of BIBLE_BOOKS) {
    for (const a of [book.key, ...book.aliases]) {
      const c = compactText(a);
      if (!c || seen.has(c)) continue;
      seen.add(c);
      list.push({ alias: c, key: book.key });
    }
  }
  list.sort((a, b) => b.alias.length - a.alias.length);
  return list;
})();

function translateBookAlias(compactQuery: string): string | null {
  for (const { alias, key } of ALIAS_COMPACT) {
    if (compactQuery.startsWith(alias)) return key + compactQuery.slice(alias.length);
  }
  return null;
}

interface VerseSearchRow {
  verse: VerseIndexVerse;
  vc: string;
  rc: string;
  ec: string;
  pc: string;
  packRank: number;
}

const searchTableCache = new WeakMap<VerseIndex, VerseSearchRow[]>();

function getSearchTable(index: VerseIndex): VerseSearchRow[] {
  const cached = searchTableCache.get(index);
  if (cached) return cached;
  const rank = new Map<string, number>();
  index.packs.forEach((p, i) => {
    rank.set(p.id, i);
    if (p.compactId) rank.set(p.compactId, i);
  });
  const rows: VerseSearchRow[] = index.verses.map((verse) => ({
    verse,
    vc: compactText(verse.verseKey),
    rc: compactText(verse.reference),
    ec: compactText(verse.englishReference),
    pc: compactText(verse.packCode),
    packRank: rank.get(verse.packId) ?? 999,
  }));
  searchTableCache.set(index, rows);
  return rows;
}

function scoreRow(row: VerseSearchRow, forms: string[]): number {
  let best = 0;
  for (const q of forms) {
    if (!q) continue;
    let s = 0;
    if (q === row.vc || (row.pc && q === row.pc)) s = 1000;
    else if (q === row.rc || q === row.ec) s = 990;
    else if (row.rc.startsWith(q)) s = 900;
    else if (row.ec.startsWith(q)) s = 880;
    else if (row.vc.startsWith(q)) s = 860;
    else if (row.rc.includes(q)) s = 700 - Math.min(60, row.rc.indexOf(q));
    else if (row.ec.includes(q)) s = 680 - Math.min(60, row.ec.indexOf(q));
    else if (row.vc.includes(q)) s = 660 - Math.min(60, row.vc.indexOf(q));
    else if (row.pc && row.pc.startsWith(q)) s = 620;
    if (s > best) best = s;
  }
  return best;
}

/**
 * 정본 성구 검색 — 한글(`고전`, `시 119`) · 영문(`1cor`, `1 Corinthians`) · 키(`1cor-2-12`)
 * 입력 시 점수순 최대 `limit`건(기본 6건)을 돌려준다. 일치가 없으면 빈 배열.
 */
export function searchVerses(
  index: VerseIndex | null | undefined,
  query: string,
  limit = 6
): VerseIndexVerse[] {
  if (!index || !index.verses.length) return [];
  const raw = compactText(query);
  if (!raw) return [];

  const forms = new Set<string>([raw]);
  const parsed = parseVerseRef(query).verseKey;
  if (parsed) forms.add(compactText(parsed));
  const translated = translateBookAlias(raw);
  if (translated) forms.add(translated);
  const formList = Array.from(forms).filter(Boolean);

  const scored: Array<{ row: VerseSearchRow; score: number }> = [];
  for (const row of getSearchTable(index)) {
    const score = scoreRow(row, formList);
    if (score > 0) scored.push({ row, score });
  }
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.row.packRank - b.row.packRank ||
      a.row.verse.order - b.row.verse.order ||
      a.row.verse.packCode.localeCompare(b.row.verse.packCode)
  );
  const max = Math.max(1, Math.min(limit, 20));
  return scored.slice(0, max).map((x) => x.row.verse);
}

/**
 * 입력한 `verseRef`/`verseKey` 가 정본 인덱스에 있는지 찾는다.
 *  · 선택된 표준 키(`verseKey`)가 있으면 그걸 먼저, 없으면 `parseVerseRef(verseRef)` 로 파생한 키로 찾는다.
 *  · 정본에 없으면 null → 업로드 시트가 부드러운 안내 배지(차단 금지)를 띄운다.
 */
export function findVerseInIndex(
  index: VerseIndex | null | undefined,
  input: { verseRef?: string | null; verseKey?: string | null }
): VerseIndexVerse | null {
  if (!index || !index.verses.length) return null;
  const ref = String(input.verseRef ?? '').trim();
  const keyOverride = String(input.verseKey ?? '').trim().toLowerCase();
  if (!ref && !keyOverride) return null;

  const derived = keyOverride || (ref ? parseVerseRef(ref).verseKey || '' : '');
  if (derived) {
    const lower = derived.toLowerCase();
    const hit = index.verses.find((v) => v.verseKey === lower);
    if (hit) return hit;
  }

  const direct = compactText(ref);
  if (direct) {
    for (const v of index.verses) {
      if (compactText(v.verseKey) === direct) return v;
    }
    const translated = translateBookAlias(direct);
    if (translated) {
      for (const v of index.verses) {
        if (compactText(v.verseKey) === translated) return v;
      }
    }
  }
  return null;
}

/** 표시용 성구 참조 — 한국어 UI 는 정본 한글 `reference`, 그 외(en/ja)는 `englishReference` */
export function verseDisplayReference(verse: VerseIndexVerse, lang: 'ko' | 'en' | 'ja'): string {
  if (lang === 'ko') return verse.reference || verse.englishReference;
  return verse.englishReference || verse.reference;
}
