import { execSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// Daily Music Player — React 19 + Vite 6 + TypeScript 5.7 단일 SPA.
// 엔트리는 루트 index.html 하나. public/ 정적 자산(아이콘 · manifest · sw.js · samples/)은
// Vite 가 dist/ 루트로 그대로 복사하고, 루트 data/(i18n JSON)는 closeBundle 플러그인이 dist/data/ 로 복사한다.
// GitHub Pages 배포는 .github/workflows/deploy-pages.yml 이 맡는다(base: '/DailyMusicPlayer/').
// Service Worker 캐시 버전은 빌드마다 dist/sw.js 의 CACHE_NAME 을 `dmp-YYYYMMDD-HHmmss-shortSha` 로 자동 주입한다.

const ROOT = dirname(fileURLToPath(import.meta.url));
const RUNTIME_DIRS = ['data'] as const;
const SW_PREFIX = 'dmp';
const I18N_FILE = 'data/daily-music-player_i18n.json';

/** UTC 빌드 시각(YYYYMMDD-HHmmss) + git short SHA(실패 시 local) → 예: dmp-20261227-071530-a1b2c3d */
function swCacheVersion(): string {
  const iso = new Date().toISOString(); // YYYY-MM-DDTHH:mm:ss.sssZ
  const stamp = `${iso.slice(0, 10).replace(/-/g, '')}-${iso.slice(11, 19).replace(/:/g, '')}`;
  let sha = 'local';
  try {
    sha = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim() || 'local';
  } catch {
    /* git 이 없거나 저장소 밖이면 local */
  }
  return `${SW_PREFIX}-${stamp}-${sha}`;
}

/**
 * 빌드 산출물 dist/sw.js 의 `const CACHE_NAME = '...';` 한 줄을 자동 버전으로 치환한다.
 * public/sw.js 의 `dmp-dev` 는 개발/미빌드용 기본값이며 빌드 결과에는 남지 않는다.
 */
function swCacheVersionPlugin(): Plugin {
  return {
    name: 'dmp-sw-cache-version',
    apply: 'build',
    closeBundle() {
      const swFile = resolve(ROOT, 'dist', 'sw.js');
      if (!existsSync(swFile)) return;
      const version = swCacheVersion();
      const before = readFileSync(swFile, 'utf8');
      const after = before.replace(/^const CACHE_NAME = '[^']*';/m, `const CACHE_NAME = '${version}';`);
      if (after === before) {
        throw new Error("[sw-cache-version] dist/sw.js 에서 const CACHE_NAME = '...'; 를 찾지 못했습니다.");
      }
      writeFileSync(swFile, after, 'utf8');
      console.log(`[sw-cache-version] dist/sw.js CACHE_NAME = '${version}'`);
    },
  };
}

/**
 * 빌드 산출물(dist/)에 런타임 정적 자산(data/)을 원본 그대로 복사한다.
 * 정본 `data/daily-music-player_i18n.json` 이 없으면 빌드를 실패시킨다.
 */
function copyRuntimeAssetsPlugin(): Plugin {
  return {
    name: 'dmp-copy-runtime-assets',
    apply: 'build',
    closeBundle() {
      const i18nSrc = resolve(ROOT, I18N_FILE);
      if (!existsSync(i18nSrc)) {
        throw new Error(`[copy-runtime-assets] ${I18N_FILE} 정본을 찾지 못했습니다.`);
      }
      const outDir = resolve(ROOT, 'dist');
      for (const dir of RUNTIME_DIRS) {
        const src = resolve(ROOT, dir);
        if (!existsSync(src)) continue;
        cpSync(src, resolve(outDir, dir), { recursive: true });
      }
      console.log(`[copy-runtime-assets] copied ${RUNTIME_DIRS.join('/')} -> dist/ (${I18N_FILE})`);
    },
  };
}

export default defineConfig({
  plugins: [react(), swCacheVersionPlugin(), copyRuntimeAssetsPlugin()],
  base: '/DailyMusicPlayer/',
  build: {
    outDir: 'dist',
  },
});
