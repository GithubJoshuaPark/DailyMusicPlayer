#!/usr/bin/env node
/**
 * 공유하기·딥링크 — `src/lib/shareTrack.ts` 단위 테스트.
 * 실행: node scripts/test_shareTrack.mjs  (또는 PATH 에 node 22 를 둔 뒤 npm run test:share)
 * esbuild 로 TS 모듈을 임시 번들한 뒤 검증한다.
 */
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const tmp = mkdtempSync(path.join(tmpdir(), 'dmp-share-'));
const outfile = path.join(tmp, 'shareTrack.mjs');

await build({
  entryPoints: [path.join(root, 'src/lib/shareTrack.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile,
  logLevel: 'silent',
});

const mod = await import(pathToFileURL(outfile).href);
const {
  DEFAULT_APP_URL,
  HQ_SHARE_OG_BASE,
  isShareableTrack,
  resolveShareTrackId,
  resolveShareUrl,
  readTrackDeepLinkId,
  matchesDeepLinkTrack,
  shareContent,
} = mod;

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
function ok(name, cond) {
  eq(name, !!cond, true);
}

const publicTrack = {
  id: 'fs-abc123',
  docId: 'abc123',
  title: '금빛 줄',
  artist: '몽글',
  source: 'firestore',
  visibility: 'public',
};
const privateTrack = { ...publicTrack, visibility: 'private' };
const sampleTrack = { id: 'sample-john5-24-v4', title: '건너온 아침', artist: '몽글', source: 'sample' };

/* 1) 기본 상수 */
eq('DEFAULT_APP_URL', DEFAULT_APP_URL, 'https://githubjoshuapark.github.io/DailyMusicPlayer/');
eq('HQ_SHARE_OG_BASE', HQ_SHARE_OG_BASE, 'https://asia-northeast3-joshua-24f46.cloudfunctions.net/dmpShareOg');

/* 2) 공유 가능 판정 */
eq('public track shareable', isShareableTrack(publicTrack), true);
eq('private track not shareable', isShareableTrack(privateTrack), false);
eq('sample track not shareable', isShareableTrack(sampleTrack), false);
eq('null not shareable', isShareableTrack(null), false);
eq('firestore visibility undefined shareable', isShareableTrack({ ...publicTrack, visibility: undefined }), true);
eq('firestore without id/docId not shareable', isShareableTrack({ ...publicTrack, id: '', docId: '' }), false);

/* 3) 공유 URL 분기 — 공개 Firestore 곡 → 문서 ID(docId) 로 dmpShareOg */
eq('public track ko url', resolveShareUrl(publicTrack, 'ko'), `${HQ_SHARE_OG_BASE}?track=abc123&lang=ko`);
eq('public track en url', resolveShareUrl(publicTrack, 'en'), `${HQ_SHARE_OG_BASE}?track=abc123&lang=en`);
eq('public track ja url', resolveShareUrl(publicTrack, 'ja'), `${HQ_SHARE_OG_BASE}?track=abc123&lang=ja`);
eq('unknown lang falls back to ko', resolveShareUrl(publicTrack, 'fr'), `${HQ_SHARE_OG_BASE}?track=abc123&lang=ko`);
eq('docId preferred over fs- id', resolveShareTrackId(publicTrack), 'abc123');
eq('id fallback when docId missing', resolveShareUrl({ ...publicTrack, docId: undefined }, 'ko'), `${HQ_SHARE_OG_BASE}?track=fs-abc123&lang=ko`);
eq('private track → DEFAULT_APP_URL', resolveShareUrl(privateTrack, 'ko'), DEFAULT_APP_URL);
eq('sample track → DEFAULT_APP_URL', resolveShareUrl(sampleTrack, 'ko'), DEFAULT_APP_URL);
eq('null track → DEFAULT_APP_URL', resolveShareUrl(null, 'ko'), DEFAULT_APP_URL);
eq('undefined track → DEFAULT_APP_URL', resolveShareUrl(undefined, 'ja'), DEFAULT_APP_URL);

/* 4) XSS · 인코딩 안전 — 위험 문자는 전부 percent-encode 되고 그대로 노출되지 않는다 */
const evil = { ...publicTrack, id: 'fs-evil', docId: 'a b/<script>alert("x")&\'?q=1#h' };
const evilUrl = resolveShareUrl(evil, 'ko');
ok('evil id not raw <', !evilUrl.includes('<') && !evilUrl.includes('>'));
ok('evil id not raw quote', !evilUrl.includes('"') && !evilUrl.includes("'"));
ok('evil id not raw space', !evilUrl.includes(' '));
ok('evil id encoded', evilUrl.includes('a%20b%2F%3Cscript%3Ealert%28%22x%22%29%26%27%3Fq%3D1%23h'));
const parsed = new URL(evilUrl);
eq('evil id round-trips via query', parsed.searchParams.get('track'), 'a b/<script>alert("x")&\'?q=1#h');
eq('evil url host stays HQ', parsed.origin, 'https://asia-northeast3-joshua-24f46.cloudfunctions.net');
eq('evil url path stays dmpShareOg', parsed.pathname, '/dmpShareOg');
eq('evil url lang untouched', parsed.searchParams.get('lang'), 'ko');

/* 5) 딥링크 `?track=` 파싱 */
eq('deep link simple', readTrackDeepLinkId('?track=abc123'), 'abc123');
eq('deep link with other params', readTrackDeepLinkId('?foo=1&track=fs-abc_123-XY&lang=ko'), 'fs-abc_123-XY');
eq('deep link without ?', readTrackDeepLinkId('track=abc123'), 'abc123');
eq('deep link trims space', readTrackDeepLinkId('?track=%20abc123%20'), 'abc123');
eq('deep link missing → null', readTrackDeepLinkId('?foo=1'), null);
eq('deep link empty → null', readTrackDeepLinkId('?track='), null);
eq('deep link null → null', readTrackDeepLinkId(null), null);
eq('deep link empty string → null', readTrackDeepLinkId(''), null);
eq('deep link XSS rejected', readTrackDeepLinkId('?track=' + encodeURIComponent('<script>alert(1)</script>')), null);
eq('deep link quotes rejected', readTrackDeepLinkId('?track=' + encodeURIComponent('a"b')), null);
eq('deep link too long rejected', readTrackDeepLinkId('?track=' + 'a'.repeat(81)), null);
eq('deep link 80 chars accepted', readTrackDeepLinkId('?track=' + 'a'.repeat(80)), 'a'.repeat(80));

/* 6) 딥링크 id ↔ 트랙 매칭 — docId · id · fs-{docId} 모두 허용 */
eq('match docId', matchesDeepLinkTrack(publicTrack, 'abc123'), true);
eq('match id', matchesDeepLinkTrack(publicTrack, 'fs-abc123'), true);
eq('match fs-prefixed docId', matchesDeepLinkTrack(publicTrack, 'fs-abc123'), true);
eq('match prefixed docId when id differs', matchesDeepLinkTrack({ id: 'other', docId: 'abc123' }, 'fs-abc123'), true);
eq('no match', matchesDeepLinkTrack(publicTrack, 'zzz'), false);
eq('no match null id', matchesDeepLinkTrack(publicTrack, null), false);
eq('no match null track', matchesDeepLinkTrack(null, 'abc123'), false);

/* 7) shareContent — navigator.share 우선 · AbortError 조용히 무시 · 클립보드 폴백 */
const origNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
function setNavigator(value) {
  Object.defineProperty(globalThis, 'navigator', { value, configurable: true, writable: true });
}
function restoreNavigator() {
  if (origNavDesc) Object.defineProperty(globalThis, 'navigator', origNavDesc);
  else delete globalThis.navigator;
}

const payload = { title: 'Daily Music Player', text: 'hello', url: `${HQ_SHARE_OG_BASE}?track=abc123&lang=ko` };

{
  let calledWith = null;
  setNavigator({
    share: async (data) => {
      calledWith = data;
    },
  });
  eq('share success → shared', await shareContent(payload), 'shared');
  eq('share payload forwarded', calledWith, payload);
}
{
  let clipboardCalled = 0;
  setNavigator({
    share: async () => {
      const err = new Error('user cancelled');
      err.name = 'AbortError';
      throw err;
    },
    clipboard: { writeText: async () => { clipboardCalled += 1; } },
  });
  eq('AbortError → cancelled', await shareContent(payload), 'cancelled');
  eq('AbortError does not copy', clipboardCalled, 0);
}
{
  const copied = [];
  setNavigator({
    share: async () => {
      throw new TypeError('share unavailable');
    },
    clipboard: { writeText: async (u) => { copied.push(u); } },
  });
  eq('share failure → clipboard fallback copied', await shareContent(payload), 'copied');
  eq('clipboard got url', copied, [payload.url]);
}
{
  const copied = [];
  setNavigator({ clipboard: { writeText: async (u) => { copied.push(u); } } });
  eq('no share → clipboard copied', await shareContent(payload), 'copied');
  eq('clipboard url (no share)', copied, [payload.url]);
}
{
  setNavigator({
    clipboard: { writeText: async () => { throw new Error('denied'); } },
  });
  eq('clipboard denied → failed', await shareContent(payload), 'failed');
}
{
  setNavigator({});
  eq('no share no clipboard → failed', await shareContent(payload), 'failed');
}
restoreNavigator();

rmSync(tmp, { recursive: true, force: true });

console.log(`\nshareTrack tests: ${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
