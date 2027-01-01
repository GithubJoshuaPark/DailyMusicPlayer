/**
 * verseRefParser — PR #15 성구 참조 파서 (파일명 · 제목 · 아티스트 → verseKey · verseRef · pack)
 *
 *  · 파일명 규칙: `dbt60-{YYYY-MM-DD}-{pack}-{NN}-{verseKey}.{ext}`
 *      예) `dbt60-2026-12-29-tms60-26-1cor2-12.mp3`
 *      → { verseKey: '1cor-2-12', verseRef: '1 Corinthians 2:12', pack: 'tms60-26' }
 *      (`{pack}-{NN}` 를 합친 `tms60-26` 이 Firestore `pack` 값 — 2026-12-28/29 공개 곡 백필과 같은 값)
 *  · 자유 표기: `1Cor2:12` · `1 Corinthians 2:12` · `1John 5:13` · `Revelation 3:20` · `고전 2:12`
 *      · 복수 절: `1Cor 2:12-13` · `1 Corinthians 2:12,13` · `1cor2-12_13` → `1cor-2-12_13`
 *      · 3절 이상 연속 구간은 DBT60 정본과 같이 **끝점 표기** `start_end` — `1 Corinthians 2:12-14` → `1cor-2-12_14`
 *        (정본 `verse-index.json` 실측: `james-1-2_4` = James 1:2-4 · `1cor-12-4_6` = 1 Corinthians 12:4-6)
 *      · 파일명 확장자(.mp3/.png/…) · 경로 · `Revelation3_20_Gospel` 같은 접미사가 있어도 읽는다.
 *  · verseKey 표준: 소문자 영문 약어 + `-` + 장 + `-` + 절 (복수 절 `_` 연결)
 *      예) `1cor-2-12`, `1john-5-13`, `1cor-3-16`, `john-1-12`, `rev-3-20`, `1cor-2-12_13`
 *  · verseRef 표시: 정식 영문 이름 + 장:절 — 예) `1 Corinthians 2:12`
 *  · **업로드 절대 차단 금지**: 성경 구절이 아닌 일반 파일명(`song.mp3`, `IMG_1234.mp3`, `안쪽의 등불`)은
 *      `{ verseKey: null, verseRef: null, pack: null }` 로 조용히 통과한다(예외를 던지지 않는다).
 */

export interface VerseRefParseResult {
  /** 표준 키 — 예 `1cor-2-12` · 못 찾으면 null */
  verseKey: string | null;
  /** 표시용 성구 참조 — 예 `1 Corinthians 2:12` · 못 찾으면 null */
  verseRef: string | null;
  /** 팩 — `dbt60-…` 파일명의 `{pack}-{NN}` (예 `tms60-26`) · 없으면 null */
  pack: string | null;
}

export const EMPTY_VERSE_REF: VerseRefParseResult = { verseKey: null, verseRef: null, pack: null };

interface BibleBook {
  /** verseKey·파일명에 쓰는 소문자 약어 (예 `1cor`, `john`, `rev`) */
  key: string;
  /** 정식 영문 표시 이름 (예 `1 Corinthians`) */
  name: string;
  /** 소문자 별칭 — 영문 약어/전체 이름/한글 약어 */
  aliases: string[];
}

/** 66권 — key · 정식 영문 이름 · 별칭(영문 약어 · 한글 약어) */
export const BIBLE_BOOKS: BibleBook[] = [
  { key: 'gen', name: 'Genesis', aliases: ['genesis', 'gen', 'gn', '창세기', '창'] },
  { key: 'exod', name: 'Exodus', aliases: ['exodus', 'exod', 'exo', 'ex', '출애굽기', '출'] },
  { key: 'lev', name: 'Leviticus', aliases: ['leviticus', 'lev', 'lv', '레위기', '레'] },
  { key: 'num', name: 'Numbers', aliases: ['numbers', 'num', 'nm', '민수기', '민'] },
  { key: 'deut', name: 'Deuteronomy', aliases: ['deuteronomy', 'deut', 'dt', '신명기', '신'] },
  { key: 'josh', name: 'Joshua', aliases: ['joshua', 'josh', 'jos', '여호수아', '수'] },
  { key: 'judg', name: 'Judges', aliases: ['judges', 'judg', 'jdg', '사사기', '삿'] },
  { key: 'ruth', name: 'Ruth', aliases: ['ruth', 'ru', '룻기', '룻'] },
  { key: '1sam', name: '1 Samuel', aliases: ['1 samuel', '1sam', '1sa', '1sm', '1 sam', '사무엘상', '삼상'] },
  { key: '2sam', name: '2 Samuel', aliases: ['2 samuel', '2sam', '2sa', '2sm', '2 sam', '사무엘하', '삼하'] },
  { key: '1kgs', name: '1 Kings', aliases: ['1 kings', '1kgs', '1kg', '1ki', '1 king', '열왕기상', '왕상'] },
  { key: '2kgs', name: '2 Kings', aliases: ['2 kings', '2kgs', '2kg', '2ki', '2 king', '열왕기하', '왕하'] },
  { key: '1chr', name: '1 Chronicles', aliases: ['1 chronicles', '1chr', '1ch', '역대상', '대상'] },
  { key: '2chr', name: '2 Chronicles', aliases: ['2 chronicles', '2chr', '2ch', '역대하', '대하'] },
  { key: 'ezra', name: 'Ezra', aliases: ['ezra', 'ezr', '에스라', '스'] },
  { key: 'neh', name: 'Nehemiah', aliases: ['nehemiah', 'neh', 'ne', '느헤미야', '느'] },
  { key: 'esth', name: 'Esther', aliases: ['esther', 'esth', 'est', '에스더', '에'] },
  { key: 'job', name: 'Job', aliases: ['job', 'jb', '욥기', '욥'] },
  { key: 'ps', name: 'Psalms', aliases: ['psalms', 'psalm', 'ps', 'psa', 'psm', '시편', '시'] },
  { key: 'prov', name: 'Proverbs', aliases: ['proverbs', 'prov', 'prv', 'pro', '잠언', '잠'] },
  { key: 'eccl', name: 'Ecclesiastes', aliases: ['ecclesiastes', 'eccl', 'ecc', 'ec', '전도서', '전'] },
  { key: 'song', name: 'Song of Solomon', aliases: ['song of solomon', 'song of songs', 'song', 'sos', 'ss', '아가', '아'] },
  { key: 'isa', name: 'Isaiah', aliases: ['isaiah', 'isa', '이사야', '사'] },
  { key: 'jer', name: 'Jeremiah', aliases: ['jeremiah', 'jer', '예레미야', '렘'] },
  { key: 'lam', name: 'Lamentations', aliases: ['lamentations', 'lam', '예레미야애가', '애'] },
  { key: 'ezek', name: 'Ezekiel', aliases: ['ezekiel', 'ezek', 'eze', 'ezk', '에스겔', '겔'] },
  { key: 'dan', name: 'Daniel', aliases: ['daniel', 'dan', 'dn', '다니엘', '단'] },
  { key: 'hos', name: 'Hosea', aliases: ['hosea', 'hos', 'ho', '호세아', '호'] },
  { key: 'joel', name: 'Joel', aliases: ['joel', 'jol', 'jl', '요엘', '욜'] },
  { key: 'amos', name: 'Amos', aliases: ['amos', 'amo', '아모스', '암'] },
  { key: 'obad', name: 'Obadiah', aliases: ['obadiah', 'obad', 'ob', '오바댜', '옵'] },
  { key: 'jonah', name: 'Jonah', aliases: ['jonah', 'jon', 'jnh', '요나', '욘'] },
  { key: 'mic', name: 'Micah', aliases: ['micah', 'mic', 'mc', '미가', '미'] },
  { key: 'nah', name: 'Nahum', aliases: ['nahum', 'nah', 'na', '나훔', '나'] },
  { key: 'hab', name: 'Habakkuk', aliases: ['habakkuk', 'hab', '합', '하박국'] },
  { key: 'zeph', name: 'Zephaniah', aliases: ['zephaniah', 'zeph', 'zep', '스바냐', '습'] },
  { key: 'hag', name: 'Haggai', aliases: ['haggai', 'hag', 'hg', '학개', '학'] },
  { key: 'zech', name: 'Zechariah', aliases: ['zechariah', 'zech', 'zec', '스가랴', '슥'] },
  { key: 'mal', name: 'Malachi', aliases: ['malachi', 'mal', '말라기', '말'] },
  { key: 'matt', name: 'Matthew', aliases: ['matthew', 'matt', 'mat', 'mt', '마태복음', '마'] },
  { key: 'mark', name: 'Mark', aliases: ['mark', 'mrk', 'mk', '마가복음', '막'] },
  { key: 'luke', name: 'Luke', aliases: ['luke', 'luk', 'lk', '누가복음', '눅'] },
  { key: 'john', name: 'John', aliases: ['john', 'jhn', 'jn', '요한복음', '요'] },
  { key: 'acts', name: 'Acts', aliases: ['acts', 'act', 'ac', '사도행전', '행'] },
  { key: 'rom', name: 'Romans', aliases: ['romans', 'rom', 'ro', 'rm', '로마서', '롬'] },
  { key: '1cor', name: '1 Corinthians', aliases: ['1 corinthians', '1cor', '1co', '1 cor', '고린도전서', '고전'] },
  { key: '2cor', name: '2 Corinthians', aliases: ['2 corinthians', '2cor', '2co', '2 cor', '고린도후서', '고후'] },
  { key: 'gal', name: 'Galatians', aliases: ['galatians', 'gal', 'ga', '갈라디아서', '갈'] },
  { key: 'eph', name: 'Ephesians', aliases: ['ephesians', 'eph', 'ep', '에베소서', '엡'] },
  { key: 'phil', name: 'Philippians', aliases: ['philippians', 'phil', 'php', '빌립보서', '빌'] },
  { key: 'col', name: 'Colossians', aliases: ['colossians', 'col', 'cl', '골로새서', '골'] },
  { key: '1thess', name: '1 Thessalonians', aliases: ['1 thessalonians', '1thess', '1thes', '1th', '1 thess', '데살로니가전서', '살전'] },
  { key: '2thess', name: '2 Thessalonians', aliases: ['2 thessalonians', '2thess', '2thes', '2th', '2 thess', '데살로니가후서', '살후'] },
  { key: '1tim', name: '1 Timothy', aliases: ['1 timothy', '1tim', '1ti', '1tm', '1 tim', '디모데전서', '딤전'] },
  { key: '2tim', name: '2 Timothy', aliases: ['2 timothy', '2tim', '2ti', '2tm', '2 tim', '디모데후서', '딤후'] },
  { key: 'titus', name: 'Titus', aliases: ['titus', 'tit', 'ti', '디도서', '딛'] },
  { key: 'phlm', name: 'Philemon', aliases: ['philemon', 'phlm', 'phm', '빌레몬서', '몬'] },
  { key: 'heb', name: 'Hebrews', aliases: ['hebrews', 'hebr', 'heb', '히브리서', '히'] },
  { key: 'james', name: 'James', aliases: ['james', 'jas', 'jam', 'jm', '야고보서', '약'] },
  { key: '1pet', name: '1 Peter', aliases: ['1 peter', '1pet', '1pe', '1pt', '1 pet', '베드로전서', '벧전'] },
  { key: '2pet', name: '2 Peter', aliases: ['2 peter', '2pet', '2pe', '2pt', '2 pet', '베드로후서', '벧후'] },
  { key: '1john', name: '1 John', aliases: ['1 john', '1john', '1jn', '1jhn', '1 jo', '요한일서', '요한1서', '요일'] },
  { key: '2john', name: '2 John', aliases: ['2 john', '2john', '2jn', '2jhn', '요한이서', '요한2서', '요이'] },
  { key: '3john', name: '3 John', aliases: ['3 john', '3john', '3jn', '3jhn', '요한삼서', '요한3서', '요삼'] },
  { key: 'jude', name: 'Jude', aliases: ['jude', 'jud', 'jd', '유다서', '유'] },
  { key: 'rev', name: 'Revelation', aliases: ['revelation', 'revelations', 'rev', 'rv', '요한계시록', '요한묵시록', '계'] },
];

/** 정규화 — 소문자 · 점 제거 · 공백 하나로 */
function normalizeText(input: string): string {
  return String(input || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\./g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 별칭 → 정규식 조각 (영문 별칭의 공백은 `[\s._-]*` 로 느슨하게) */
function aliasPattern(alias: string): string {
  const norm = alias.trim().toLowerCase().replace(/\./g, '');
  if (/[가-힣]/.test(norm)) return escapeRe(norm);
  const parts = norm.split(/\s+/).filter(Boolean);
  return parts.map(escapeRe).join('[\\s._-]*');
}

/** 매칭된 별칭 문자열 → 책 (공백·점·하이픈 제거 후 compact 별칭 맵으로 찾는다) */
const COMPACT_ALIAS_MAP = new Map<string, BibleBook>();
const ALIAS_PATTERNS: string[] = [];
{
  const patternSet = new Set<string>();
  for (const book of BIBLE_BOOKS) {
    for (const alias of [book.key, ...book.aliases]) {
      const compact = alias.toLowerCase().replace(/[\s._-]/g, '');
      if (compact && !COMPACT_ALIAS_MAP.has(compact)) COMPACT_ALIAS_MAP.set(compact, book);
      const pat = aliasPattern(alias);
      if (pat && !patternSet.has(pat)) {
        patternSet.add(pat);
        ALIAS_PATTERNS.push(pat);
      }
    }
  }
  // 긴 별칭을 먼저 — `1 corinthians` 가 `1 cor` 보다, `1john` 이 `john` 보다 먼저 시도된다
  ALIAS_PATTERNS.sort((a, b) => b.length - a.length);
}

const BOOK_ALT = ALIAS_PATTERNS.join('|');

/**
 * 본문 어디엔가 나타난 성구 참조 하나를 찾는다.
 *  - 책 별칭 + (공백·점·하이픈) + 장 + 구분자(`:` `.` `_` `-`) + 절(범위·목록 허용)
 */
const VERSE_RE = new RegExp(
  `(?<![A-Za-z0-9가-힣])(${BOOK_ALT})(?![A-Za-z가-힣])([\\s.\\-]*?)(\\d{1,3})(?:[:._\\-](\\d{1,3}(?:\\s*[-_,]\\s*\\d{1,3})*))`,
  'i'
);

interface VerseMatch {
  index: number;
  book: BibleBook;
  chapter: number;
  verses: number[];
  /** 원본 절 문자열(예 `12-14` · `12,13` · `1-3, 23-24`) — 표시용 `verseRef` 범위 보존에 쓴다 */
  verseRaw: string;
}

function bookOfAlias(matched: string): BibleBook | null {
  const compact = matched.toLowerCase().replace(/[\s._-]/g, '');
  return COMPACT_ALIAS_MAP.get(compact) ?? null;
}

/**
 * 절 문자열 → 절 번호 목록.
 *
 *  · **DBT60 정본 `verse-index.json` 실측 규약 (371구절 중 복수 절 115건)**:
 *      복수 절 키는 모두 `_` 연결이고, 연속 구간(`a-b`)은 절을 펼친 배열이 아니라 **끝점 표기** `start_end` 이다.
 *      예) `james-1-2_4` = James 1:2-4 · `1cor-12-4_6` = 1 Corinthians 12:4-6 · `ps-103-11_13` = Psalms 103:11-13.
 *      떨어져 있는 절도 `_` 로 잇는다(`john-1-1_14` = John 1:1,14 · `ps-139-1_3_23_24` = Psalms 139:1-3, 23-24).
 *  · 그래서 `2:12-14` 를 [12, 14] 끝점만 담는 이 함수의 동작은 **의도된 정본 정합**이다.
 *      연속 정수 배열 [12, 13, 14] 로 펼쳐 `1cor-2-12_13_14` 를 만들면 정본 규약과 어긋난다 — 펼치지 않는다.
 *      `parseVerseRef('1 Corinthians 2:12-14').verseKey === '1cor-2-12_14'`.
 */
function parseVerses(raw: string): number[] {
  const out: number[] = [];
  for (const part of raw.split(/[-_,]/)) {
    const n = Number(String(part).trim());
    if (Number.isInteger(n) && n >= 1 && n <= 200 && !out.includes(n)) out.push(n);
  }
  return out;
}

function findVerseMatch(text: string): VerseMatch | null {
  if (!text) return null;
  const norm = normalizeText(text);
  const m = VERSE_RE.exec(norm);
  if (!m) return null;
  const book = bookOfAlias(m[1]);
  if (!book) return null;
  const chapter = Number(m[3]);
  const verses = parseVerses(m[4]);
  if (!Number.isInteger(chapter) || chapter < 1 || chapter > 150 || !verses.length) return null;
  return { index: m.index, book, chapter, verses, verseRaw: m[4] };
}

/**
 * 절 목록 → verseKey 조각 · verseRef 조각.
 *  · verseKey — `verses`(끝점 규약 배열)를 `_` 로 잇는다(정본 `start_end` 와 일치).
 *  · verseRef — 입력 표기가 범위(`a-b`)면 그 범위를 그대로 표시한다(예 `2:12-14` → `1 Corinthians 2:12-14`).
 *    단, 단일 숫자만 연속으로 나열된 경우(`12,13` · `12_13` · `19,20`)는 기존처럼 `12-13` 으로 접는다.
 */
function buildRefs(book: BibleBook, chapter: number, verses: number[], verseRaw = ''): { verseKey: string; verseRef: string } {
  const key = `${book.key}-${chapter}-${verses.join('_')}`;
  const tokens = String(verseRaw || '').split(/[, _]+/).map((s) => s.trim()).filter(Boolean);
  const groups: Array<{ a: number; b: number | null }> = [];
  let parsedTokens = tokens.length > 0;
  for (const t of tokens) {
    const tm = /^(\d{1,3})(?:-(\d{1,3}))?$/.exec(t);
    if (!tm) {
      parsedTokens = false;
      break;
    }
    groups.push({ a: Number(tm[1]), b: tm[2] !== undefined ? Number(tm[2]) : null });
  }
  let tail: string;
  if (parsedTokens && groups.length) {
    if (groups.every((g) => g.b === null)) {
      const nums = groups.map((g) => g.a);
      const consecutive = nums.length >= 2 && nums.every((v, i) => i === 0 || v === nums[i - 1] + 1);
      tail = consecutive ? `${chapter}:${nums[0]}-${nums[nums.length - 1]}` : `${chapter}:${nums.join(',')}`;
    } else {
      tail = `${chapter}:${groups.map((g) => (g.b !== null ? `${g.a}-${g.b}` : `${g.a}`)).join(',')}`;
    }
  } else {
    const consecutive = verses.length >= 2 && verses.every((v, i) => i === 0 || v === verses[i - 1] + 1);
    if (consecutive) tail = `${chapter}:${verses[0]}-${verses[verses.length - 1]}`;
    else if (verses.length >= 2) tail = `${chapter}:${verses.join(',')}`;
    else tail = `${chapter}:${verses[0]}`;
  }
  return { verseKey: key, verseRef: `${book.name} ${tail}` };
}

/** 경로·확장자 제거 — `C:\\x\\dbt60-….mp3` → `dbt60-…` · `dbt60-….mp3` → `dbt60-…` */
function stripPathAndExt(name: string): string {
  let base = String(name || '').replace(/\\/g, '/');
  const slash = base.lastIndexOf('/');
  if (slash >= 0) base = base.slice(slash + 1);
  base = base.replace(/\.(?:mp3|m4a|mp4|webm|wav|aac|ogg|lrc|txt|png|jpg|jpeg|webp)$/i, '');
  return base.trim();
}

/** `dbt60-{YYYY-MM-DD}-{pack}-{NN}-{verseKey}` 파일명 파싱 결과 */
export interface Dbt60FilenameParts {
  date: string;
  /** `{pack}-{NN}` — 예 `tms60-26` (Firestore `pack` 값과 같은 모양) */
  pack: string;
  verseKey: string;
  verseRef: string;
}

/**
 * `dbt60-{YYYY-MM-DD}-{pack}-{NN}-{verseKey}.{ext}` 파일명만 정밀 파싱.
 * 예) `dbt60-2026-12-29-tms60-26-1cor2-12.mp3`
 *  → { date: '2026-12-29', pack: 'tms60-26', verseKey: '1cor-2-12', verseRef: '1 Corinthians 2:12' }
 */
export function parseDbt60Filename(name: string | null | undefined): Dbt60FilenameParts | null {
  const stem = stripPathAndExt(String(name || ''));
  const m = /^dbt60[-_](\d{4}-\d{2}-\d{2})[-_](.+)$/i.exec(stem);
  if (!m) return null;
  const date = m[1];
  const rest = m[2];
  // `{pack}-{NN}-{verse}` — 하이픈 경계마다 verse 부분이 성구로 읽히는지 본다(가장 왼쪽 경계부터)
  for (let i = 1; i < rest.length; i += 1) {
    if (rest[i - 1] !== '-' && rest[i - 1] !== '_') continue;
    const candidate = rest.slice(i);
    const vm = findVerseMatch(candidate);
    if (vm && vm.index === 0) {
      const pack = rest.slice(0, i - 1).trim();
      const refs = buildRefs(vm.book, vm.chapter, vm.verses, vm.verseRaw);
      return { date, pack, verseKey: refs.verseKey, verseRef: refs.verseRef };
    }
  }
  return null;
}

/**
 * 파일명 · 제목 · 아티스트 등 임의 문자열에서 성구 참조를 조용히 추출한다.
 *  · 성경 구절/`dbt60-…` 파일명이 아니면 `{ verseKey: null, verseRef: null, pack: null }` — 절대 예외 없음.
 */
export function parseVerseRef(input: string | null | undefined): VerseRefParseResult {
  const raw = String(input ?? '').trim();
  if (!raw) return { ...EMPTY_VERSE_REF };

  // 1) dbt60 파일명 — pack + verseKey + verseRef
  const dbt = parseDbt60Filename(raw);
  if (dbt) {
    return { verseKey: dbt.verseKey, verseRef: dbt.verseRef, pack: dbt.pack };
  }

  // 2) 자유 성구 표기 — 파일명이면 경로·확장자를 떼고 본다
  const text = stripPathAndExt(raw) || raw;
  const vm = findVerseMatch(text);
  if (!vm) return { ...EMPTY_VERSE_REF };
  const refs = buildRefs(vm.book, vm.chapter, vm.verses, vm.verseRaw);

  // 3) `dbt60-…` 처럼은 아니지만 팩 토큰이 붙어 있으면(예: `… · tms60-26`) 함께 줍는다
  const packMatch = /\b([a-z]{2,10}\d{1,3}-\d{1,3})\b/i.exec(text);
  const pack = packMatch ? packMatch[1].toLowerCase() : null;

  return { verseKey: refs.verseKey, verseRef: refs.verseRef, pack };
}

/** 성구 참조 문자열의 표준 키만 필요할 때 (예: 업로드 문서 `verseKey`) */
export function verseKeyOf(input: string | null | undefined): string | null {
  return parseVerseRef(input).verseKey;
}
