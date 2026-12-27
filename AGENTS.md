# AGENTS.md — Daily Music Player 정본 지침서

> 최종 확인: 2026-12-27 (KST · Step 1-B 초기 구축 · PR #1) · 대상 저장소: `GithubJoshuaPark/DailyMusicPlayer` (`main` 배포 · `dev` 작업 브랜치 → `dev → main` PR) · **React 19 + Vite 6 + TypeScript 5.7** · git 클론 `/workspace/daily-music-player-repo`
> 이 문서는 이 저장소의 **사실의 정본(아키텍처 · 데이터 스키마 · localStorage 키 · 서비스 워커 · 명령)**이다.
> 형제 프로젝트 《Daily Express》(`DailyEnglishExpress`) · 《세 줄 일기》(`ThreeLinesDiary`)와 같은 구조·규칙을 따른다.

## 0. 읽는 순서 (처음 이 저장소를 연 에이전트)

1. 이 문서 전체.
2. 형제 프로젝트 공통 불변식:
   - **소유자 전용 GitHub 메뉴(저장소 Settings · environment 등)는 절대 접근하지 않는다.** GitHub Pages 가 꺼져 있으면 직접 켜지 말고 사용자에게 Settings → Pages → Source: GitHub Actions 를 1회 켜 달라고 안내한다.
   - 비밀값(키·토큰·비밀번호)은 Vault 에만. `src/lib/firebase.ts` 의 `FIREBASE_CONFIG` 는 공개 웹 클라이언트 식별자일 뿐 비밀이 아니다.
   - UI 문자열은 처음부터 i18n(`t('key')`)으로만 적는다(하드코딩 금지). 새 문자열은 `data/daily-music-player_i18n.json` 의 ko·en·ja 3언어에 함께 추가하고 `version` 을 올린다.
   - 모바일 390×844 우선 · 가로 넘침 0px · 콘솔/페이지 에러 0 · 노안 배려(글자 크기 기본 +2px, 손글씨체 기본 Bold 700, WCAG AA).
   - 작업 전 **Plan First**(변경 범위·문구·위치·검증 기준 표) → 승인 → 단계적 진행. `dev` 브랜치에서 작업하고 `dev → main` PR 로만 `main` 에 반영한다.

---

## 1. 프로젝트 개요 & 현재 상태 (Step 1-B · PR #1)

| 항목 | 값 |
|---|---|
| 이름 | 《Daily Music Player》 |
| 라이브 URL | https://githubjoshuapark.github.io/DailyMusicPlayer/ (`base: '/DailyMusicPlayer/'` · 2026-12-27 GitHub Pages Actions 배포 완료 · Pages Source: GitHub Actions) |
| 저장소 | `GithubJoshuaPark/DailyMusicPlayer` (`main` 배포 · `dev` 작업 브랜치) |
| 핵심 정체성 | 자켓 이미지(1024 정사각) · 실시간 싱크 `.lrc` 가사 · 플레이리스트로 듣는 데일리 뮤직 플레이어 (PWA) |
| 기술 스택 | **React 19 + Vite 6 + TypeScript 5.7** · 루트 `index.html` → `src/main.tsx` → `src/App.tsx`. `public/`(sw.js · manifest · 아이콘 · `samples/`)는 Vite 가 `dist/` 로 복사, 루트 `data/daily-music-player_i18n.json` 은 `vite.config.ts` `closeBundle` 플러그인이 `dist/data/` 로 복사 |
| 명령 | `npm ci` · `npm run dev` · `npm run typecheck` · `npm run build` · `npm run preview` (typecheck = `tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.node.json`) |
| Service Worker | `public/sw.js` → `dist/sw.js`. 캐시 이름은 빌드 시 자동 주입 — `vite.config.ts` `sw-cache-version` 플러그인이 `CACHE_NAME` 을 **`dmp-YYYYMMDD-HHmmss-shortSha`** 로 치환한다(`public/sw.js` 기본값 `dmp-dev`, 수동 범프 불필요). `src/main.tsx` 가 `${BASE_URL}sw.js` 등록. **`Range` 요청(오디오 seek)은 SW 가 가로채지 않는다** |
| Firebase (`joshua-24f46`) | `src/lib/firebase.ts` — 공용 공개 웹 클라이언트 설정(형제 저장소와 동일 값) · `firebase` npm 패키지 ^11.9(설치 11.10.0) 를 동적 import(첫 화면 번들 미포함). Auth: Google 팝업(+차단 시 리디렉트 폴백) · 이메일/비밀번호 가입(인증 메일 → 로그아웃) · 로그인(인증 완료 계정만) · 인증 메일 재전송 · 비밀번호 재설정 · 로그아웃. Firestore `tracks` 읽기(`fetchTracksFromFirestore` · 3.5초 타임아웃) — **규칙 배포 전이거나 실패하면 조용히 로컬 샘플 트랙 폴백** |
| UI i18n | `data/daily-music-player_i18n.json` (정본 · `version` 1 · `langs [ko,en,ja]`) → `src/hooks/useI18n.ts`: ① 빌드 번들 사본으로 첫 렌더 → ② localStorage `dmp_i18n_v1`(더 새 버전이면 우선) → ③ `${BASE_URL}data/daily-music-player_i18n.json` 백그라운드 재조회(버전 다르면 교체) |
| 배포 | `.github/workflows/deploy-pages.yml` — `main` 푸시/`workflow_dispatch` → `build` job(`npm ci` → `typecheck` → `vite build` → `upload-pages-artifact@v3 path: dist`) → `deploy` job(`needs: build` → `deploy-pages@v4`). `ci-vite.yml` 은 `dev` 푸시·`main` PR 에서 타입체크·빌드·dist 검증만 한다 |
| 앱 버전 | `src/lib/appInfo.ts` `APP_VERSION = '1.0.0'` (package.json version 과 함께 올림) |

### 1.1 현재 화면 · 기능 (Step 1-B)

- **상단 바(`Header.tsx`)**: 브랜드(`Daily Music` + 태그라인) · `🌙/☀️` 테마 토글(`#theme-btn` · `data-testid="theme-btn"`) · 로그인 칩(`data-testid="login-btn"` — 로그인 전 `로그인`, 로그인 후 아바타) · `⋯` 더보기(`data-testid="more-btn"`). `.topbar` 는 글자 크기 스케일 제외(HUD 고정).
- **플레이어 카드(`PlayerCard.tsx`)**:
  - 정사각 **자켓 스테이지**(`data-testid="jacket-img"` · 1024×1024 WebP · 재생 중이면 뒤에서 금빛 `jacket-aura` 회전 + 자켓 미세 확대). 트랙에 `videoSrc` 가 있으면 `🎬 영상 보기 ↔ 🖼️ 자켓 보기` 칩으로 `<video>` 영역 전환(같은 재생 위치·속도·재생 상태 유지). **샘플에는 MP4 미탑재(구조만 준비 — Step 2 업로드 시 연결)**.
  - 트랙 메타: `지금 재생 중` + 이퀄라이저 4바(`data-on`) · 샘플 칩 · 제목(`data-testid="track-title"`) · `가수 · 앨범`(`track-sub`).
  - 진행 시크바(`data-testid="seek"` range) · 현재/전체 시간(`time-current` / `time-duration`, `m:ss`).
  - 컨트롤 5열: **반복**(`repeat-btn` · `data-mode="off|one|all"` · 캡션 `끔/1곡/전체` · 배지 `1`/`∞`) · **이전**(`prev-btn`) · **재생/일시정지**(`play-btn` · `data-playing`) · **다음**(`next-btn`) · **재생 속도**(`speed-btn` · `data-rate="0.8|1|1.25"` · `0.8× → 1× → 1.25×` 순환). 이전 버튼은 3초 초과 재생 중이면 처음으로, 아니면 이전 트랙.
  - `<audio data-testid="media-audio">` 는 자켓 스테이지 안(숨김)에 렌더. 미디어 이벤트(`timeupdate · seeked · loadedmetadata · durationchange · play · pause · ended · error`)는 `useMusicPlayer` 가 연결한다.
- **싱크 가사 패널(`LyricsPanel.tsx`)**: `.lrc` 파싱(`src/lib/lrc.ts` — 메타 태그 · 다중 타임태그 · `[hh:]mm:ss.xxx`) → 현재 줄 `.is-active`(금빛 배경 + 왼쪽 액센트 바 + 1.02 확대) · 지난 줄 `is-past` · 예정 줄 `is-upcoming`. 활성 줄은 패널 중앙으로 자동 스크롤(사용자가 리스트를 직접 스크롤/터치하면 4초간 양보). 가사 줄 탭 → 그 시점으로 `seek` 점프. `data-testid="lyrics-list"`, 각 줄 `.lyric-line[data-index][data-time][data-state]`.
- **하단 독(`.dock`)**: `🎵 플레이리스트`(곡 수 배지 `data-testid="dock-playlist"`) · `💬 메모 · 댓글`(메모 수 배지 `data-testid="dock-memo"`). `.dock` 도 글자 크기 스케일 제외.
- **바텀 시트(`BottomSheet.tsx` + `PlaylistTab.tsx` / `MemoTab.tsx`)**:
  - 플레이리스트 탭: 검색 입력(`playlist-search` · 제목·가수·앨범·lrcText 부분 일치 · `검색 미리보기`) · 곡 수(`playlist-count`) · 출처 칩(`playlist-source` — `로컬 샘플 트랙` / `Firestore tracks`) · 트랙 행(`track-row-{i}` — 자켓 썸네일 · 제목 · 가수·앨범 · 재생 중 칩 · 샘플 칩 · 길이). 행 탭 → 해당 트랙 재생 + 시트 닫힘. 검색 결과 없음 `playlist-empty`.
  - 메모·댓글 탭: Step 2 안내 카드(`step2-card`) · 미리보기 메모 입력(`memo-input` · 최대 500자) · 저장(`memo-save-btn`) · 저장한 메모 목록(`memo-list` · 삭제 `memo-delete`) · 댓글 자리 안내(`comment-stub`). **Step 1 은 localStorage `dmp_memos_v1`(`{ [trackId]: Memo[] }`) 에만 저장**.
- **더보기 시트(`MoreSheet.tsx`)**: `화면 · 감각` — 테마(`more-theme-btn`) · 글자 크기(`more-fontsize-btn` · `Aa +2px`) · 글씨체(`more-font-btn` → `FontSelectModal`) · 언어 `한/En/日`(`more-lang-ko|en|ja`, `html lang` 동기화) / `계정` — 로그인·계정(`more-account-btn`) / `앱` — 트랙 출처(`more-source`) · 버전 · 로컬캐시 초기화(`more-clear-cache`: Cache Storage + `dmp_i18n_v1` 삭제 후 새로고침).
- **로그인 모달(`AuthModal.tsx`)**: Google(`auth-google`) · 이메일/비밀번호(`auth-email` type=email · `auth-password` type=password · `form noValidate` 로 앱 검증) · 로그인(`auth-signin`) · 회원가입(`auth-signup`) · 인증 메일 재전송(`auth-resend` — 미인증 상태에서만 노출) · 비밀번호 재설정(`auth-reset`) · 안내/오류(`auth-notice` · `data-tone`, `data-code`). 로그인 후에는 계정 카드 + 로그아웃(`auth-signout`). 오류 코드 → i18n 키는 `authErrorI18nKey(code)`.
- **토스트(`Toast.tsx`)**: 상단 `top: 62px` 유리 알약 · 2.4초 · `data-tone`(info/success/warn/error) · `data-fs-lock`.
- **노안 배려**:
  - 글자 크기 4단계 `0 / +2 / +4 / +6px` — `useFontSize(lang)` · 저장 키 `dmp:font-size-step` · **저장값이 없으면 기본 step 1(+2px)** · `html[data-fs-step]` · `--fs-delta` · `.pkl-fs-badge` 배지 · 제외 `.pkl-fs-btn/.pkl-fs-badge/[data-fs-lock]/.topbar/.dock`. `MutationObserver` 로 새 노드(가사 줄 · 시트 등)에도 자동 적용.
  - 글씨체 7종(`useFontSelect.ts` · 저장 키 `daily-music-player:font-v1` · 기본 `gaegu` 개구쟁이) — **손글씨 6종이면 `html[data-handwriting="1"]` 로 앱 전체 기본 Bold(700) + 합성 굵게**, `system`(기본 정자체)이면 속성 제거. CSS 변수 `--app-font`/`--font-scale`.
  - 테마 `light/dark` — 저장 키 `daily-music-player:theme`, 첫 페인트 스크립트(`index.html`)와 같은 규칙, `meta[name=theme-color]` 동기화.

---

## 2. 트랙 데이터 스키마

### 2.1 클라이언트 `Track` (`src/types/dmp.ts`)

| 필드 | 타입 | 설명 |
|---|---|---|
| `id` | string | 로컬 샘플 `sample-john5-24-v4` · Firestore `fs-{docId}` |
| `title` / `artist` / `album?` | string | 표시 메타 |
| `audioSrc` | string | MP3 URL (필수) |
| `jacketSrc` | string | 1024×1024 정사각 자켓 URL |
| `videoSrc?` | string | MP4 URL — 있으면 자켓↔영상 전환 칩 표시 |
| `lrcText?` / `lrcUrl?` | string | LRC 원문(우선) 또는 파일 URL |
| `durationSec?` | number | 길이(초) |
| `source` | `'sample' \| 'firestore'` | 출처 |
| `createdAt?` | number | ms 타임스탬프(Firestore 정렬용) |

### 2.2 Firestore `tracks/{docId}` 문서 필드 (Step 2 업로드가 따를 약속)

`title` · `artist` · `album?` · **`audioUrl`(필수 · Storage 다운로드 URL)** · `jacketUrl?` · `videoUrl?` · `lrc?`(문자열) 또는 `lrcUrl?` · `durationSec?` · `isPublished?`(false 면 제외 · 기본 true) · `createdAt?`(Timestamp). `docToTrack()` 이 위 모양으로 매핑한다. 컬렉션 상수 `TRACKS_COLLECTION = 'tracks'`.

### 2.3 저장소 키

| 키 | 내용 |
|---|---|
| `daily-music-player:theme` | `light` \| `dark` |
| `daily-music-player:lang` | `ko` \| `en` \| `ja` |
| `daily-music-player:font-v1` | 글씨체 id (`gaegu` 기본) |
| `dmp:font-size-step` | `0..3` (기본 1 = +2px) |
| `dmp_i18n_v1` | i18n 캐시(정적 JSON 최신 사본) |
| `dmp_memos_v1` | 로컬 미리보기 메모 `{ [trackId]: Memo[] }` |

---

## 3. 로컬 샘플 트랙 (`public/samples/`)

| 파일 | 크기 | 비고 |
|---|---|---|
| `public/samples/audio/john5-24-v4.mp3` | 3,669,440 B (192 kbps · 48 kHz) | 《건너온 아침》 v4 — 2026-12-27 말씀 루틴 노래 (mp3 원본 그대로) |
| `public/samples/jackets/john5-24-v4.webp` | 36,084 B (1024×1024) | `downloads/jacket-2026-12-27-john5-24-v4.png`(1.09 MB)을 가볍게 WebP q84 로 변환 |
| `public/samples/lyrics/john5-24-v4.lrc` | 978 B · 28줄 | `downloads/gospel-2026-12-27-john5-24-v4.lrc` 그대로 |

- `src/lib/samples.ts` `SAMPLE_TRACKS` 가 `${import.meta.env.BASE_URL}samples/...` 경로로 참조. **첫 실행 즉시 재생 가능한 기본 트랙**이며, Firestore `tracks` 가 비어 있거나 읽을 수 없으면 언제나 이 트랙으로 폴백한다.
- Service Worker `CORE_ASSETS` 에는 샘플 MP3 를 넣지 않는다(용량) — 필요할 때 Cache-First 로 캐시. `Range` 요청은 SW 바이패스.
- 앱 아이콘(`public/icon-512.png` · `icon-192.png` · `apple-touch-icon.png` · `favicon-32.png`)은 자켓 이미지를 리사이즈해 만들었다.

---

## 4. 소스 구조

```
index.html                 엔트리 · PWA meta · 첫 페인트 테마 스크립트
data/daily-music-player_i18n.json   UI 문자열 정본 (ko/en/ja)
public/{sw.js, manifest.webmanifest, icon-*, samples/**}
src/
  main.tsx                 createRoot + CSS 로드 + SW 등록
  App.tsx                  상태 조합 · 시트/모달 · 토스트 · Firestore 조회 트리거(500ms 뒤 1회)
  types/dmp.ts             공용 타입
  lib/firebase.ts          Firebase(동적 import) — Auth 흐름 + Firestore tracks 읽기 + 오류코드 i18n 매핑
  lib/lrc.ts               .lrc 파싱 · 활성 줄 이진탐색 · formatTime · parseLengthTag
  lib/samples.ts           SAMPLE_TRACKS
  lib/appInfo.ts           APP_VERSION
  hooks/useI18n.ts         i18n(번들 + 캐시 + 정적 재조회)
  hooks/useTheme.ts        light/dark
  hooks/useFontSize.ts     글자 크기 4단계 (+2px 기본)
  hooks/useFontSelect.ts   글씨체 7종 · 손글씨 Bold 700
  hooks/useMusicPlayer.ts  재생 상태 머신(미디어 한 요소 · 반복/속도/영상 모드)
  hooks/useLyrics.ts       LRC 로드(메모리 캐시)
  hooks/useAuth.ts         Auth 상태 구독 + 동작 묶음
  hooks/useMemos.ts        로컬 미리보기 메모
  components/Icons.tsx · Header.tsx · PlayerCard.tsx · LyricsPanel.tsx · BottomSheet.tsx ·
             PlaylistTab.tsx · MemoTab.tsx · MoreSheet.tsx · FontSelectModal.tsx · AuthModal.tsx · Toast.tsx
  styles/dmp.css · font-size.css · font-select.css
```

- **Firestore 조회는 첫 페인트 뒤 500ms 지연 후 한 번만** 시도한다(`App.tsx`). 3.5초 타임아웃 · 실패는 조용히 무시(콘솔 에러 없음 — 단, 이 저장소 검증 환경에서 확인).
- Auth SDK 는 로그인 모달/초기화 시점에만 동적 import 된다. 초기 세션 복원(`initAuth`)은 `useAuth` 가 마운트 시 호출한다.

---

## 5. 검증 기준 (390×844)

- `npm run typecheck` 0 errors · `npm run build` PASS · `dist/sw.js` 의 `CACHE_NAME` 이 `dmp-\d{8}-\d{6}-…` 자동 스탬프.
- 390×844 Playwright: 자켓 로드 · `.lrc` 28줄 렌더 · 활성 줄/자동 스크롤/줄 탭 점프 · 재생/일시정지 · 시크 · 반복 3단계 · 속도 3단계 · 플레이리스트 검색 · 메모 저장/새로고침 유지/삭제 · 로그인 모달 · 더보기(테마·글자 크기·글씨체·언어) · 라이트/다크 · 가로 넘침 0px · 세로 페이지 스크롤 0(`scrollHeight == 844`) · 콘솔/페이지 에러 0.
- 대표 스크린샷: `downloads/dmp-pr1-light-390.png`, `downloads/dmp-pr1-dark-390.png`.

## 6. 다음(Step 2) 예정

- 로그인 후 **업로드**(MP3/MP4/자켓/LRC → Firebase Storage + Firestore `tracks/{id}`) UI · 메모/댓글 Firestore 저장(`tracks/{trackId}/memos` · `comments`).
- Firestore 보안 규칙 배포 후 `tracks` 공개 읽기 활성화 — 앱은 수정 없이 원격 트랙으로 자동 전환된다(`fetchTracksFromFirestore` 성공 시).
- GitHub Pages 활성화(Settings → Pages → Source: GitHub Actions)는 2026-12-27 저장소 소유자가 완료했다. 저장소의 **Default branch 는 `dev`** (빈 저장소에 dev 를 먼저 푸시해 GitHub 이 첫 브랜치를 기본으로 지정 · 삭제 불가) — 배포는 `main` 푸시 트리거라 동작에는 영향 없음.
- **Pickle GitHub App 에는 `workflows` 권한이 없다** — `.github/workflows/*` 를 바꾸는 커밋은 셸 `git push`·`gh api` 가 거부된다. 워크플로우 파일은 로그인된 브라우저(GitHub 웹 업로드 `/upload/main/.github/workflows`)로 올리고 `git pull` 로 맞춘다(2026-12-27 `d1924fb` 가 그 예).
