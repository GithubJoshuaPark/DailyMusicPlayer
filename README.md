# 🎧 Daily Music Player

> 자켓 이미지와 실시간 싱크 가사로 듣는 데일리 뮤직 플레이어 — **React 19 + Vite 6 + TypeScript 5.7**

- 라이브(예정): https://githubjoshuapark.github.io/DailyMusicPlayer/
- 저장소: `GithubJoshuaPark/DailyMusicPlayer` (`main` 배포 · `dev` 작업 브랜치 → `dev → main` PR)

## 기능 (Step 1-B · PR #1)

- 🖼️ **자켓 스테이지** — 1024×1024 정사각 자켓(WebP 36 KB) · 재생 중이면 금빛 후광이 천천히 회전 · 트랙에 MP4(`videoSrc`)가 있으면 `🎬 영상 보기 ↔ 🖼️ 자켓 보기` 로 영상 영역 전환(같은 재생 위치 유지)
- 🎵 **플레이어** — 재생/일시정지 · 이전/다음 · 진행 시크바(현재/전체 시간) · 반복 모드(`반복 끔 → 한 곡 반복 → 전체 반복`) · 재생 속도(`0.8× → 1× → 1.25×`)
- 🎤 **싱크 가사(.lrc)** — 실시간 하이라이트 · 현재 줄 자동 스크롤 · 가사 줄을 누르면 그 시점으로 점프
- 📃 **플레이리스트 시트** — 트랙 목록 · 검색 미리보기(제목·가수·앨범) · 재생 중 표시 · 길이
- 📝 **메모 · 댓글 탭** — Step 2 연동 안내 + 이 기기에만 저장하는 미리보기 메모(새로고침 유지 · 삭제)
- 👤 **로그인 준비(Firebase `joshua-24f46`)** — Google 계정 · 이메일/비밀번호(인증 메일) · 비밀번호 재설정 · 로그아웃 · 세션 복원
- 🗂️ **Firestore `tracks` 조회 준비** — 규칙 배포 전에는 로컬 샘플 트랙으로 완벽 폴백
- 👓 **노안 배려 & 감각** — 글자 크기 4단계(기본 +2px) · 손글씨체 6종 + 기본 정자체(손글씨는 앱 전체 Bold 700) · 라이트/다크 · 유리(glass) 카드 · 390×844 모바일 우선 · 가로 넘침 0px
- 🌐 **UI i18n** — `data/daily-music-player_i18n.json` (`ko / en / ja`)
- 📲 **PWA** — `public/sw.js`(캐시 이름 빌드 시 `dmp-YYYYMMDD-HHmmss-shortSha` 자동 주입) · manifest · 아이콘

### 첫 실행 샘플 트랙

**《건너온 아침》 v4** (John 5:24 · 2026-12-27 · 2분 32초) — `public/samples/`
- `audio/john5-24-v4.mp3` · `jackets/john5-24-v4.webp` (1024×1024) · `lyrics/john5-24-v4.lrc` (28줄)

## 시작하기

```bash
npm ci
npm run dev        # http://localhost:5173/DailyMusicPlayer/
npm run typecheck  # tsc --noEmit (src + vite.config.ts)
npm run build      # typecheck + vite build → dist/
npm run preview    # dist 미리보기
```

## 배포

- `main` 푸시 → `.github/workflows/deploy-pages.yml` (build → deploy 2-job GitHub Pages Actions)
- `dev` 푸시 / `main` 대상 PR → `.github/workflows/ci-vite.yml` (typecheck + build + dist/SW 검증)
- GitHub Pages 는 저장소 **Settings → Pages → Source: GitHub Actions** 로 1회 켜야 반영된다.

## Firebase 트랙 문서 약속 (Step 2 업로드)

`tracks/{docId}` — `title` · `artist` · `album?` · `audioUrl`(필수) · `jacketUrl?` · `videoUrl?` · `lrc?` | `lrcUrl?` · `durationSec?` · `isPublished?` · `createdAt?`

## 문서

- 정본 지침서: [`AGENTS.md`](./AGENTS.md)
- 라이선스: [MIT](./LICENSE) © 2026 Joshua Park
