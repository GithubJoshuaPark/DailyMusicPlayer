# CLAUDE.md — Daily Music Player

이 저장소의 정본 지침서는 [`AGENTS.md`](./AGENTS.md) 다. 작업 전에 `AGENTS.md` 를 먼저 읽는다.

- 라이브: https://githubjoshuapark.github.io/DailyMusicPlayer/ (GitHub Pages Actions 2-job 배포 · `main` 푸시)
- 스택: React 19 + Vite 6 + TypeScript 5.7 · `base: '/DailyMusicPlayer/'`
- 명령: `npm ci` · `npm run dev` · `npm run typecheck` · `npm run build` · `npm run preview`
- 규칙 요약: `dev` 브랜치 작업 → `dev → main` PR · 소유자 전용 GitHub Settings 메뉴 접근 금지 · UI 문자열은 `data/daily-music-player_i18n.json`(ko/en/ja) · 390×844 · 가로 넘침 0px · 콘솔 에러 0 · 글자 크기 기본 +2px · 손글씨체 기본 Bold(700).
