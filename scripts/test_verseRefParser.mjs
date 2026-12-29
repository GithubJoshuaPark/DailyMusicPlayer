#!/usr/bin/env node
/**
 * PR #15 — `src/lib/verseRefParser.ts` 단위 테스트.
 * 실행: node scripts/test_verseRefParser.mjs  (또는 PATH 에 node 22 를 둔 뒤 npm run test:verse)
 * esbuild 로 TS 모듈을 임시 번들한 뒤 검증한다.
 */
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const tmp = mkdtempSync(path.join(tmpdir(), 'dmp-verse-'));
const outfile = path.join(tmp, 'verseRefParser.mjs');

await build({
  entryPoints: [path.join(root, 'src/lib/verseRefParser.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile,
  logLevel: 'silent',
});

const mod = await import(pathToFileURL(outfile).href);
const { parseVerseRef, parseDbt60Filename } = mod;
void readFileSync;

let pass = 0;
const fails = [];
function eq(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    pass += 1;
  } else {
    fails.push(`${name}\n    expected ${e}\n    actual   ${a}`);
    console.log(`FAIL ${name}\n     expected ${e}\n     actual   ${a}`);
  }
}

/* 1) dbt60 파일명 규칙 */
eq('dbt60 2026-12-29 mp3', parseVerseRef('dbt60-2026-12-29-tms60-26-1cor2-12.mp3'), {
  verseKey: '1cor-2-12',
  verseRef: '1 Corinthians 2:12',
  pack: 'tms60-26',
});
eq('dbt60 2026-12-28 png (jacket)', parseVerseRef('dbt60-2026-12-28-tms60-25-1cor3-16.png'), {
  verseKey: '1cor-3-16',
  verseRef: '1 Corinthians 3:16',
  pack: 'tms60-25',
});
eq('dbt60 john 1:12', parseVerseRef('dbt60-2026-12-20-tms60-18-john1-12.mp3'), {
  verseKey: 'john-1-12',
  verseRef: 'John 1:12',
  pack: 'tms60-18',
});
eq('dbt60 1john 5:13', parseVerseRef('dbt60-2026-12-27-tms60-24-1john5-13.mp3'), {
  verseKey: '1john-5-13',
  verseRef: '1 John 5:13',
  pack: 'tms60-24',
});
eq('dbt60 rev 3:20', parseVerseRef('dbt60-2026-12-26-tms60-23-rev3-20.mp3'), {
  verseKey: 'rev-3-20',
  verseRef: 'Revelation 3:20',
  pack: 'tms60-23',
});
eq('dbt60 multi verse', parseVerseRef('dbt60-2026-12-30-tms60-27-1cor2-12_13.mp3'), {
  verseKey: '1cor-2-12_13',
  verseRef: '1 Corinthians 2:12-13',
  pack: 'tms60-27',
});
eq('dbt60 suffix jacket', parseVerseRef('dbt60-2026-12-29-tms60-26-1cor2-12-jacket.webp'), {
  verseKey: '1cor-2-12',
  verseRef: '1 Corinthians 2:12',
  pack: 'tms60-26',
});
eq('dbt60 standard hyphen verseKey', parseVerseRef('dbt60-2026-12-29-tms60-26-1cor-2-12.mp3'), {
  verseKey: '1cor-2-12',
  verseRef: '1 Corinthians 2:12',
  pack: 'tms60-26',
});
eq('dbt60 parse parts', parseDbt60Filename('dbt60-2026-12-29-tms60-26-1cor2-12.mp3'), {
  date: '2026-12-29',
  pack: 'tms60-26',
  verseKey: '1cor-2-12',
  verseRef: '1 Corinthians 2:12',
});
eq('dbt60 non-verse → null parts', parseDbt60Filename('dbt60-2026-12-29-tms60-26-custom.mp3'), null);

/* 2) 자유 성구 표기 */
eq('1Cor2:12', parseVerseRef('1Cor2:12'), { verseKey: '1cor-2-12', verseRef: '1 Corinthians 2:12', pack: null });
eq('1 Corinthians 2:12', parseVerseRef('1 Corinthians 2:12'), { verseKey: '1cor-2-12', verseRef: '1 Corinthians 2:12', pack: null });
eq('1John 5:13', parseVerseRef('1John 5:13'), { verseKey: '1john-5-13', verseRef: '1 John 5:13', pack: null });
eq('1 John 5:13', parseVerseRef('1 John 5:13'), { verseKey: '1john-5-13', verseRef: '1 John 5:13', pack: null });
eq('Revelation 3:20', parseVerseRef('Revelation 3:20'), { verseKey: 'rev-3-20', verseRef: 'Revelation 3:20', pack: null });
eq('Rev. 3:20', parseVerseRef('Rev. 3:20'), { verseKey: 'rev-3-20', verseRef: 'Revelation 3:20', pack: null });
eq('Revelation3_20_Gospel.txt', parseVerseRef('Revelation3_20_Gospel.txt'), { verseKey: 'rev-3-20', verseRef: 'Revelation 3:20', pack: null });
eq('John 1:12', parseVerseRef('John 1:12'), { verseKey: 'john-1-12', verseRef: 'John 1:12', pack: null });
eq('고전 2:12', parseVerseRef('고전 2:12'), { verseKey: '1cor-2-12', verseRef: '1 Corinthians 2:12', pack: null });
eq('고린도전서 3:16', parseVerseRef('고린도전서 3:16'), { verseKey: '1cor-3-16', verseRef: '1 Corinthians 3:16', pack: null });
eq('계 3:20', parseVerseRef('계 3:20'), { verseKey: 'rev-3-20', verseRef: 'Revelation 3:20', pack: null });
eq('multi range 1Cor 2:12-13', parseVerseRef('1Cor 2:12-13'), { verseKey: '1cor-2-12_13', verseRef: '1 Corinthians 2:12-13', pack: null });
eq('multi list 1 Corinthians 2:12,13', parseVerseRef('1 Corinthians 2:12,13'), { verseKey: '1cor-2-12_13', verseRef: '1 Corinthians 2:12-13', pack: null });
eq('artist string with pack', parseVerseRef('몽글 · 1 Corinthians 3:16 · tms60-25'), { verseKey: '1cor-3-16', verseRef: '1 Corinthians 3:16', pack: 'tms60-25' });

/* 3) 비성경/일반 파일명 — 절대 차단하지 않고 조용히 null */
eq('song.mp3', parseVerseRef('song.mp3'), { verseKey: null, verseRef: null, pack: null });
eq('IMG_1234.mp3', parseVerseRef('IMG_1234.mp3'), { verseKey: null, verseRef: null, pack: null });
eq('안쪽의 등불', parseVerseRef('안쪽의 등불'), { verseKey: null, verseRef: null, pack: null });
eq('조용히 건네받은 것', parseVerseRef('조용히 건네받은 것'), { verseKey: null, verseRef: null, pack: null });
eq('empty', parseVerseRef(''), { verseKey: null, verseRef: null, pack: null });
eq('null', parseVerseRef(null), { verseKey: null, verseRef: null, pack: null });
eq('undefined', parseVerseRef(undefined), { verseKey: null, verseRef: null, pack: null });
eq('사랑 3:16 (not a book)', parseVerseRef('사랑 3:16'), { verseKey: null, verseRef: null, pack: null });
eq('johnny 3:16 (not john)', parseVerseRef('johnny 3:16'), { verseKey: null, verseRef: null, pack: null });

rmSync(tmp, { recursive: true, force: true });

console.log(`\nverseRefParser tests: ${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
