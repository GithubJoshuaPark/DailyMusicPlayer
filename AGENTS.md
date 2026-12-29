# AGENTS.md — Daily Music Player 정본 지침서

> 최종 확인: 2026-12-29 (KST · **PR #17 DBT60 정본 `verse-index.json` 연동 업로드 자동완성(`src/lib/verseIndexClient.ts`) — 성구 검색(한글·영문·키) 최대 6건 추천 → 탭 1번에 `verseRef`·`verseKey`·`packCode` 자동 입력 · 팩 빠른 선택 칩 4종 · 정본에 없는 구절 부드러운 경고 배지(`upload-verse-warning` · 업로드 차단 0 · 버튼 활성 유지) · `localStorage `dmp_verse_index_v1`` version 캐시 비교 · 404/오프라인 조용히 폴백 · i18n v11(261키)** · PR #16 플레이리스트 좌우 스와이프 액션 트레이(`src/components/SwipeTrackRow.tsx`) — 내 곡 행 아래 버튼 줄 제거(행 높이 66px · 한 화면 6곡+) · `←` 스와이프 또는 `⋯` 버튼(44×44 · `aria-expanded`/`aria-controls`)으로 행 우측 뒤 `🔒 비공개`↔`🌐 공개` · `삭제` 트레이(동시에 1행만) · `→` 스와이프/다른 행·같은 행·바깥 탭으로 닫힘 · 타인 곡은 트레이 없음 · `touch-action: pan-y` + `|dx| > |dy|` 축 판정(8px) · `prefers-reduced-motion` 즉시 이동 · 삭제는 기존 `ConfirmDialog` 그대로 · i18n v10(258키)** · PR #15 파일명 자동 파싱(`src/lib/verseRefParser.ts`) · 업로드 폼 성구 참조/팩 자동 프리필 · `tracks` 선택 메타 `verseKey`/`verseRef`/`pack`/`originalFileName` 저장 · 기존 공개 6곡 백필 + `meta/publicTracks` 공급원 버전 v1(count 6) · i18n v9(256키)** · PR #14 비행기 모드 오프라인 메타 스냅샷(`dmp_tracks_meta_v1` · 공개 곡만 저장 · 실패/오프라인 시 스냅샷 복원 → IndexedDB 캐시 `blob:` 재생 → 스냅샷 없을 때만 샘플 폴백) · i18n v8(249키 · `sourceOffline`) · PR #13 부팅 시 샘플 선로딩 제거 · 업로드 타임아웃 300s · PR #12 자켓 `isDark` WCAG 상대 휘도(`< 0.45`) 분석 · 곡별 동적 테마 전환(라이트 ↔ 다크 Fade-in/Fade-out 0.65s) · 수동 오버라이드 존중 · `자켓 테마 자동 전환` 토글 · i18n v7(248키) · 기존 Firestore `tracks` 3곡 `isDark` 백필 · PR #11 전체 반복 blob 폴백·복구(공개 http(s) 트랙 원본 HTTPS 우선 · `blob:` 실패 시 원본 1회 자동 폴백 · 오류 상태 ▶ 자동 복구) · PR #10 미디어 업로드 용량 제한 5MB · PR #9 IndexedDB 미디어 캐시 `lrc` 가사 추가(`audio · jacket · lrc` 3종) · PR #8 자켓 이미지 클라이언트 WebP 자동 압축(1024px · q=0.82) · PR #7 iOS 연속 재생 + IndexedDB 캐시(`dmp_media_cache_v1`) · PR #6 유리판 투명도 0.42/0.36 · PR #5 자켓 위 투명 유리판(검정 스크림 제거) · PR #4 자켓 풀블리드 카드 배경 · Step 2 업로드·조회·메모·YouTube형 댓글 · HQ PR #52 백엔드) · 대상 저장소: `GithubJoshuaPark/DailyMusicPlayer` (`main` 배포 · `dev` 작업 브랜치 → `dev → main` PR) · **React 19 + Vite 6 + TypeScript 5.7** · git 클론 `/workspace/daily-music-player-repo`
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

## 1. 프로젝트 개요 & 현재 상태 (Step 2 · PR #2)

| 항목 | 값 |
|---|---|
| 이름 | 《Daily Music Player》 |
| 라이브 URL | https://githubjoshuapark.github.io/DailyMusicPlayer/ (`base: '/DailyMusicPlayer/'` · 2026-12-27 GitHub Pages Actions 배포 완료 · Pages Source: GitHub Actions) |
| 저장소 | `GithubJoshuaPark/DailyMusicPlayer` (`main` 배포 · `dev` 작업 브랜치) |
| 핵심 정체성 | 자켓 이미지(1024 정사각) · 실시간 싱크 `.lrc` 가사 · 플레이리스트로 듣는 데일리 뮤직 플레이어 (PWA) |
| 기술 스택 | **React 19 + Vite 6 + TypeScript 5.7** · 루트 `index.html` → `src/main.tsx` → `src/App.tsx`. `public/`(sw.js · manifest · 아이콘 · `samples/`)는 Vite 가 `dist/` 로 복사, 루트 `data/daily-music-player_i18n.json` 은 `vite.config.ts` `closeBundle` 플러그인이 `dist/data/` 로 복사 |
| 명령 | `npm ci` · `npm run dev` · `npm run typecheck` · `npm run build` · `npm run preview` (typecheck = `tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.node.json`) |
| Service Worker | `public/sw.js` → `dist/sw.js`. 캐시 이름은 빌드 시 자동 주입 — `vite.config.ts` `sw-cache-version` 플러그인이 `CACHE_NAME` 을 **`dmp-YYYYMMDD-HHmmss-shortSha`** 로 치환한다(`public/sw.js` 기본값 `dmp-dev`, 수동 범프 불필요). `src/main.tsx` 가 `${BASE_URL}sw.js` 등록. **`Range` 요청(오디오 seek)은 SW 가 가로채지 않는다** |
| Firebase (`joshua-24f46`) | `src/lib/firebase.ts` (SDK 컨텍스트 `getFirebase()` — Auth · Firestore · Functions `asia-northeast3` · Storage 동적 import) · 공용 공개 웹 클라이언트 설정(형제 저장소와 동일 값) · `firebase` npm 패키지 ^11.9(설치 11.10.0). Auth: Google 팝업(+차단 시 리디렉트 폴백) · 이메일/비밀번호 가입(인증 메일 → 로그아웃) · 로그인(인증 완료 계정만) · 인증 메일 재전송 · 비밀번호 재설정 · 로그아웃. Firestore `tracks` 읽기(`fetchTracksFromFirestore(uid)` · 3.5초 타임아웃 · HQ PR #52 복합 인덱스 2종 그대로) — 공개 `visibility == 'public'` + `orderBy('createdAt','desc')`, 로그인 시 내 곡 `authorUid == uid` + `orderBy('createdAt','desc')` 병합. **PR #14 폴백 순서 — ① 조회 성공(ok) → Firestore 목록 + 공개 곡 메타 스냅샷 `dmp_tracks_meta_v1` 갱신 → ② 실패/오프라인/타임아웃(또는 오프라인 빈 응답) → 스냅샷 복원(있을 때 · `trackSource='offline'` · 캐시 hydrate) → ③ 스냅샷도 없을 때만 로컬 샘플 트랙 폴백**(콘솔 에러 0 · `initialLoadDone` 가드 유지). 쓰기(업로드 세션 · 공개 범위 · 삭제 · 메모 · 댓글)는 `src/lib/trackStore.ts` · `src/hooks/useTrackComments.ts` |
| UI i18n | `data/daily-music-player_i18n.json` (정본 · **PR #17 `version` 11 · 261키** × `langs [ko,en,ja]` · RTDB `/i18n/daily-music-player` 도 동일 **v11** 동기화 · PR #17 새 키 3종 `uploadVerseNotInIndex`(ko `정본 인덱스에 없는 구절이에요 (자유 곡은 그대로 올릴 수 있어요)` / en `Not in the canonical verse index (free-form songs can still be uploaded)` / ja `正典インデックスにない聖句です（自由曲はそのままアップロードできます）`) · `uploadVerseSuggestAria`(ko `정본 성구 추천 목록` / en `Canonical verse suggestions` / ja `正典聖句の候補リスト`) · `uploadPackQuickLabel`(ko `정본 팩 빠른 선택` / en `Quick canonical pack select` / ja `正典パックのクイック選択`) · PR #16 새 키 2종 `swipeActionsAria`(ko `곡 관리 액션` / en `Track actions` / ja `曲の操作`) · `trackMoreAria`(ko `{title} 곡 관리 메뉴` / en `Track actions for {title}` / ja `{title} の曲メニュー`) — 트레이 라벨은 기존 `visibilityPublic`(`🌐 공개`) · `visibilityPrivate`(`🔒 비공개`) · `visToggleToPublic`/`visToggleToPrivate`(aria-label) · `trackDelete` 재사용 · PR #15 새 키 7종 `uploadFieldVerseRef` · `uploadVerseRefPlaceholder` · `uploadVerseRefHint` · `uploadFieldPack` · `uploadPackPlaceholder` · `uploadPackHint` · `uploadVerseKeyLabel` · PR #14 `sourceOffline` ko `오프라인 저장본` / en `Offline snapshot` / ja `オフライン保存`) → `src/hooks/useI18n.ts`: ① 빌드 번들 사본으로 첫 렌더 → ② localStorage `dmp_i18n_v1`(더 새 버전이면 우선) → ③ `${BASE_URL}data/daily-music-player_i18n.json` 백그라운드 재조회(버전 다르면 교체) |
| 배포 | `.github/workflows/deploy-pages.yml` — `main` 푸시/`workflow_dispatch` → `build` job(`npm ci` → `typecheck` → `vite build` → `upload-pages-artifact@v3 path: dist`) → `deploy` job(`needs: build` → `deploy-pages@v4`). `ci-vite.yml` 은 `dev` 푸시·`main` PR 에서 타입체크·빌드·dist 검증만 한다 |
| 앱 버전 | `src/lib/appInfo.ts` `APP_VERSION = '1.1.0'` (package.json version 과 함께 올림) |

### 1.1 현재 화면 · 기능 (Step 1-B + Step 2)

- **상단 바(`Header.tsx`)**: 브랜드(`Daily Music` + 태그라인) · `🌙/☀️` 테마 토글(`#theme-btn` · `data-testid="theme-btn"`) · 로그인 칩(`data-testid="login-btn"` — 로그인 전 `로그인`, 로그인 후 아바타) · `⋯` 더보기(`data-testid="more-btn"`). `.topbar` 는 글자 크기 스케일 제외(HUD 고정).
- **플레이어 카드(`PlayerCard.tsx`)**:
  - **자켓 풀블리드 + 투명 유리판(PR #5 · PR #4)** — `track && track.jacketSrc && !usingVideo` 이면 `section.player.glass.has-jacket-bg[data-bg-mode="true"]` 로 렌더: 카드 전체를 덮는 `img.player-bg-img[data-testid="jacket-img"]`(`object-fit: cover` · `object-position: center` · `inset: 0` · `border-radius: inherit` · `pointer-events: none`) + 상단 아트워크 여백 `.jacket-stage.is-bg-mode`(168px · 높이 740px 이하 112px · 덮개 없음). 트랙 그룹(`.player-track-group`: 메타 · 에러 · 시크바 · 컨트롤)은 카드 안쪽 반투명 프로스트 유리판 `.player-glass-panel`(`backdrop-filter: blur(14px) saturate(140%)` · `-webkit-` 병기 · 22px 라운드 · 1px 유리 테두리)에 담는다: 라이트 = 따뜻한 흰 유리 `rgba(255,250,244,0.64)` + 진한 잉크 `#241c14` / 다크 = 맑은 남색 유리 `rgba(28,32,54,0.56)` + 밝은 잉크 `#f7f3eb`. PR #4의 검정 스크림(`rgba(7,9,18)` · `.player-bg-scrim`)은 전면 제거. 가운데 정사각 액자(`.jacket-frame` / `.jacket-aura`)는 렌더하지 않는다. `.player-track-group` 은 폴백(자켓 없음 · 영상 모드)에서 `display: contents` 로 기존 카드 flex 배치 그대로 — 재생 중 `.player-bg-img` breathing(scale 1.015→1.04, `prefers-reduced-motion: reduce` 존중).
  - **폴백**: 자켓이 없거나 영상 재생 중(`usingVideo`)이면 기존 유리 카드 + 정사각 `.jacket-frame`(자켓 없음 `.jacket-empty` / `<video>` 영역) + 금빛 `jacket-aura` 회전 + 자켓 미세 확대 그대로. 트랙에 `videoSrc` 가 있으면 `🎬 영상 보기 ↔ 🖼️ 자켓 보기` 칩(`video-toggle`)으로 `<video>` ↔ 풀블리드 자켓 배경 전환(같은 재생 위치·속도·재생 상태 유지). **샘플에는 MP4 미탑재(구조만 준비 — Step 2 업로드 시 연결)**.
  - 트랙 메타: `지금 재생 중` + 이퀄라이저 4바(`data-on`) · 샘플 칩 · 제목(`data-testid="track-title"`) · `가수 · 앨범`(`track-sub`).
  - 진행 시크바(`data-testid="seek"` range) · 현재/전체 시간(`time-current` / `time-duration`, `m:ss`).
  - 컨트롤 5열: **반복**(`repeat-btn` · `data-mode="off|one|all"` · 캡션 `끔/1곡/전체` · 배지 `1`/`∞`) · **이전**(`prev-btn`) · **재생/일시정지**(`play-btn` · `data-playing`) · **다음**(`next-btn`) · **재생 속도**(`speed-btn` · `data-rate="0.8|1|1.25"` · `0.8× → 1× → 1.25×` 순환). 이전 버튼은 3초 초과 재생 중이면 처음으로, 아니면 이전 트랙.
  - `<audio data-testid="media-audio">` 는 자켓 스테이지 안(숨김 · 풀블리드 모드에서도 유지)에 렌더. **PR #7 부터 `!usingVideo` 이면 상시 마운트**(`playsInline` · `track.audioSrc` 가 잠시 비어도 언마운트 금지)하고 `src` 는 `useMusicPlayer` 가 `el.src` 로 직접 관리한다. 미디어 이벤트(`timeupdate · seeked · loadedmetadata · durationchange · play · pause · ended · error`)는 `useMusicPlayer` 가 연결한다. **PR #11** 부터 공개 http(s) 트랙의 `src` 는 온라인에서 원본 HTTPS 우선(IndexedDB `blob:` 캐시는 오프라인일 때만)이고, `blob:` 재생 실패 시 원본으로 1회 자동 폴백 · 오류 상태에서 ▶ 재탭 시 자동 복구한다.
- **싱크 가사 패널(`LyricsPanel.tsx`)**: 헤더 힌트(`.lyrics-hint` · `lyricsHint`)는 `white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; flex-shrink: 1` 로 모바일 390px 에서도 절대 1줄(짧은 문구 ko `탭해서 이동` · en `Tap to jump` · ja `タップで移動`). `.lrc` / `.txt` 파싱(`src/lib/lrc.ts` — 메타 태그 · 다중 타임태그 · `[hh:]mm:ss.xxx`) → 현재 줄 `.is-active`(금빛 배경 + 왼쪽 액센트 바 + 1.02 확대) · 지난 줄 `is-past` · 예정 줄 `is-upcoming`. 활성 줄은 패널 중앙으로 자동 스크롤(사용자가 리스트를 직접 스크롤/터치하면 4초간 양보). 가사 줄 탭 → 그 시점으로 `seek` 점프. `data-testid="lyrics-list"`, 각 줄 `.lyric-line[data-index][data-time][data-state]`. **타임태그가 없는 일반 텍스트 `.txt` 가사**는 `parseLrc` 가 `plain: true` · 각 줄 `time: 0` 으로 폴백하고 패널이 `data-state="plain"` (`is-plain`, 싱크 없이 전체 줄 같은 밝기 · 탭 점프 없음)으로 표시한다(빈 화면 0). **PR #9** 부터 URL 가사(`lrcUrl`)는 `useLyrics` → `fetchAndCacheLrc` 가 IndexedDB `dmp_media_cache_v1`(`kind: 'lrc'` · `text/plain; charset=utf-8`)에 저장하고, 캐시 히트 시 네트워크 재요청 0회로 표시한다(인라인 `track.lrcText` 는 즉시 파싱 · 중복 저장 안 함).
- **하단 독(`.dock`)**: `🎵 플레이리스트`(곡 수 배지 `data-testid="dock-playlist"`) · `💬 메모 · 댓글`(메모 수 배지 `data-testid="dock-memo"`). `.dock` 도 글자 크기 스케일 제외.
- **바텀 시트(`BottomSheet.tsx` + `PlaylistTab.tsx` / `MemoTab.tsx`)**:
  - 플레이리스트 탭: 검색 입력(`playlist-search` · 제목·가수·앨범·lrcText 부분 일치 · `검색 미리보기`) · 곡 수(`playlist-count`) · 출처 칩(`playlist-source` — `로컬 샘플 트랙` / `Firestore tracks` / PR #14 `오프라인 저장본`(`data-source="offline"`)) · 트랙 행(`track-row-{i}` — 자켓 썸네일 · 제목 · 가수·앨범 · 재생 중 칩 · 샘플 칩 · 길이). 행 탭 → 해당 트랙 재생 + 시트 닫힘. 검색 결과 없음 `playlist-empty`. **PR #16** 트랙 행은 `SwipeTrackRow.tsx` 가 렌더한다 — 내 곡 행 아래에 있던 `비공개로 바꾸기` · `삭제` 버튼 줄을 없애 리스트 밀도가 높아졌고(own·타인 행 모두 66px · 390×844 시트 뷰포트에 6곡 이상), 내 곡은 `←` 스와이프 또는 `⋯` 버튼으로 우측 트레이를 연다(아래 `내 곡 관리`).
  - 메모·댓글 탭: Step 2 안내 카드(`step2-card`) · 미리보기 메모 입력(`memo-input` · 최대 500자) · 저장(`memo-save-btn`) · 저장한 메모 목록(`memo-list` · 삭제 `memo-delete`) · 댓글 자리 안내(`comment-stub`). **Step 1 은 localStorage `dmp_memos_v1`(`{ [trackId]: Memo[] }`) 에만 저장**.
- **더보기 시트(`MoreSheet.tsx`)**: `화면 · 감각` — 테마(`more-theme-btn`) · 글자 크기(`more-fontsize-btn` · `Aa +2px`) · 글씨체(`more-font-btn` → `FontSelectModal`) · 언어 `한/En/日`(`more-lang-ko|en|ja`, `html lang` 동기화) / `계정` — 로그인·계정(`more-account-btn`) / `앱` — 트랙 출처(`more-source`) · 버전 · 로컬캐시 초기화(`more-clear-cache`: Cache Storage + `dmp_i18n_v1` 삭제 후 새로고침).
- **로그인 모달(`AuthModal.tsx`)**: Google(`auth-google`) · 이메일/비밀번호(`auth-email` type=email · `auth-password` type=password · `form noValidate` 로 앱 검증) · 로그인(`auth-signin`) · 회원가입(`auth-signup`) · 인증 메일 재전송(`auth-resend` — 미인증 상태에서만 노출) · 비밀번호 재설정(`auth-reset`) · 안내/오류(`auth-notice` · `data-tone`, `data-code`). 로그인 후에는 계정 카드 + 로그아웃(`auth-signout`). 오류 코드 → i18n 키는 `authErrorI18nKey(code)`.
- **토스트(`Toast.tsx`)**: 상단 `top: 62px` 유리 알약 · 2.4초 · `data-tone`(info/success/warn/error) · `data-fs-lock`.
- **노안 배려**:
  - 글자 크기 4단계 `0 / +2 / +4 / +6px` — `useFontSize(lang)` · 저장 키 `dmp:font-size-step` · **저장값이 없으면 기본 step 1(+2px)** · `html[data-fs-step]` · `--fs-delta` · `.pkl-fs-badge` 배지 · 제외 `.pkl-fs-btn/.pkl-fs-badge/[data-fs-lock]/.topbar/.dock`. `MutationObserver` 로 새 노드(가사 줄 · 시트 등)에도 자동 적용.
  - 글씨체 7종(`useFontSelect.ts` · 저장 키 `daily-music-player:font-v1` · 기본 `gaegu` 개구쟁이) — **손글씨 6종이면 `html[data-handwriting="1"]` 로 앱 전체 기본 Bold(700) + 합성 굵게**, `system`(기본 정자체)이면 속성 제거. CSS 변수 `--app-font`/`--font-scale`.
  - 테마 `light/dark` — 저장 키 `daily-music-player:theme`, 첫 페인트 스크립트(`index.html`)와 같은 규칙, `meta[name=theme-color]` 동기화. **PR #12 곡별 자켓 동적 테마** — `src/lib/jacketTheme.ts` WCAG 상대 휘도(`< 0.45 → isDark: true`) · `useTheme` `daily-music-player:auto-jacket-theme`(기본 ON) · 곡 선택(대기)·`play`·`finished(ended)` 마다 자동 전환 · 수동 🌙/☀️·더보기 테마 버튼은 **현재 곡에 한해 우선**(다음 곡에서 해제) · 자동 전환은 `localStorage` 기본 테마를 덮어쓰지 않음 · `track.isDark` 가 없으면 자켓 URL 1회 로컬 폴백 분석(실패 시 `null` → 기존 테마 유지 · 콘솔 에러 0) · 자켓 이미지 교체는 이전 `is-leaving` fade-out + 새 `is-entering` fade-in(0.65s) · 배경 그라디언트는 `.theme-fade-layer` opacity 크로스페이드 · 표면 전환 `0.65s cubic-bezier(0.22,1,0.36,1)` · `prefers-reduced-motion` 존중.

### 1.2 Step 2 화면 · 기능 (HQ PR #52 백엔드 완전 연동)

- **업로드 시트(`UploadSheet.tsx` · `+ 올리기` = `upload-open-btn`)**: 플레이리스트 상단 `＋ 올리기` →
  - 비로그인 클릭 시 AuthModal 을 열고 토스트 `uploadLoginNeededToast` 안내(시트는 열지 않음).
  - 로그인 사용자 전용 — 제목(필수 1~120자) · 아티스트/출처(선택 ≤80자) · 메모(선택 ≤2,000자) · 공개 범위(`upload-vis-private` 🔒 나만보기 = **기본** / `upload-vis-public` 🌐 모두보기) ·
    음악/영상(MP3·M4A·MP4·WebM ≤5MB · **PR #10** · 필수 · `upload-media-input`) · 자켓(WebP·JPG·PNG 원본 ≤10MB → **클라이언트 WebP 자동 압축(1024px · q=0.82) ≤2MB** · 선택 · `upload-jacket-input`) · 가사 `.lrc` / `.txt`(≤64KB · 선택 · `upload-lrc-input` · `accept=".lrc,.txt,text/plain"`).
  - **자켓 이미지 WebP 자동 압축(PR #8 · `src/lib/imageCompress.ts`)**: `compressJacketImage(file, { maxEdge=1024, quality=0.82, maxInputBytes=10MB })` — `createImageBitmap`(실패 시 `<img>` 폴백) → Canvas 비율 유지 리사이즈 → `canvas.toBlob('image/webp', quality)` → `new File([blob], '<base>.webp', { type:'image/webp' })`. 이미 가벼운 WebP(≤150KB · 긴 변 ≤1024px)는 그대로, WebP 인코딩 미지원(`blob.type !== 'image/webp'`) · 결과가 원본보다 큼(원본 ≤2MB) · 2MB 초과 지속(1회 `q=0.68` 재시도 후)은 원본 유지 안전 폴백. 선택 즉시 비동기 압축(작업 토큰으로 시트 닫힘·재선택 race 방지 · 압축 중 제출 비활성), 표시줄 `upload-jacket-name` = `이름 · 원본 크기 → 압축 크기`(압축 중 `→ 압축 중…`, `data-compressing` · `data-compressed` · `data-original-bytes` · `data-output-bytes`). 최종 업로드 직전 `trackStore.validateUploadForm` → `validateJacketFile`(2MB) 재검증 유지 · HQ Functions 변경 0건. **PR #12 자켓 `isDark` 분석** — 자켓을 고르면 `compressJacketImage` 와 병렬로 `analyzeJacketIsDark(file)` (64×64 오프스크린 캔버스 · WCAG 상대 휘도 평균 `< 0.45 → isDark: true`) 실행 → 미리보기 표시줄에 작은 배지 `🌙 다크` / `☀️ 라이트`(`data-testid="upload-jacket-theme-badge"` · `data-theme-kind=dark|light` · `data-luminance`) · `uploadTrack` 이 `typeof jacketIsDark === 'boolean'` 일 때만 `tracks/{trackId}.isDark` 저장(자켓 없는 곡은 필드 없음 · `firestore.rules` 변경 0건).
  - 파일명은 서버 검증(`^[A-Za-z0-9._-]{1,120}$`)을 통과하도록 `media.mp3|m4a|mp4|webm` · `jacket.webp|jpg|png` · 가사는 원본이 `.lrc` 든 `.txt` 든 `lyrics.lrc`(`text/plain`) 로 올린다(원본 파일명은 표시용 · HQ Functions 변경 불필요).
  - **성구 참조 · 팩 자동 프리필(PR #15 · `src/lib/verseRefParser.ts`)**: 업로드 시트에 `성구 참조(선택)`(`upload-verse-ref`) · `팩(선택)`(`upload-pack`) 입력 칸 추가 — **파일 선택 시 파일명 → (없으면) 제목 → 아티스트 순**으로 `parseVerseRef()` 가 자동 프리필(사용자가 직접 수정/삭제 가능 · 고친 값은 자동 프리필이 덮어쓰지 않음 · 새 파일을 고르면 파일명 기준으로 다시 채움). 입력한 성구 참조가 표준 키로 읽히면 `표준 키: 1cor-2-12` 배지(`upload-verse-key` · `data-key`)를 보여 준다. 저장 시 선택 필드 **`verseKey`**(`verseRef` 에서 파서로 파생) · **`verseRef`**(입력 그대로) · **`pack`** · **`originalFileName`**(업로드한 미디어 원본 파일명) 을 `tracks/{trackId}` 에 함께 기록(`firestore.rules` 변경 0건 — 선택 필드 유연 스키마). **비성경/일반 파일명(`song.mp3` · `IMG_1234.mp3` · `안쪽의 등불`)은 절대 차단하지 않고 `{ verseKey: null, verseRef: null, pack: null }` 로 조용히 통과**한다.
  - **파일명 규칙(PR #15 · Daily Bible Touch 60 루틴 산출물)**: `dbt60-{YYYY-MM-DD}-{pack}-{NN}-{verseKey}.{ext}` — 예 `dbt60-2026-12-29-tms60-26-1cor2-12.mp3`. 파일명의 `{pack}-{NN}`(`tms60-26`) 을 Firestore `pack` 값으로, `{verseKey}` 조각(`1cor2-12`)을 표준 키 `1cor-2-12` · 표시 `1 Corinthians 2:12` 로 읽는다. 자유 표기(`1Cor2:12` · `1 Corinthians 2:12` · `1John 5:13` · `Revelation 3:20` · `고전 2:12` · `계 3:20` · 복수 절 `1cor2-12_13`)도 읽고, `표준 키` 는 소문자 영문 약어-장-절(`1cor-2-12` · `1john-5-13` · `john-1-12` · `rev-3-20`, 복수 절 `1cor-2-12_13`)이다. 단위 테스트: `npm run test:verse`(`node scripts/test_verseRefParser.mjs` · 33 checks).
  - **DBT60 정본 `verse-index.json` 자동완성 · 오타 경고(PR #17 · `src/lib/verseIndexClient.ts`)**: 《Daily Bible Touch 60》 정본 `https://dailybibletouch60.web.app/data/verse-index.json` (371구절 · 4팩: `tms-60`/`tms-180`/`psalms-100`/`custom`)를 업로드 시트가 열리면 불러온다. `localStorage` 키 `dmp_verse_index_v1` 에 캐시하고 응답 `version` 이 캐시와 같으면 캐시 유지 · 다르면 갱신 · 404·오프라인·타임아웃(5초)·잘못된 JSON 은 기존 캐시 또는 `null` 로 **조용히 폴백**(업로드 폼은 절대 막히지 않는다). **팩 빠른 선택 칩**(`upload-pack-chips` · `upload-pack-chip-{compactId}` · `네비게이토 60구절 60` 등 · 탭 시 `pack` 입력 · `aria-pressed`)과 `<datalist id="upload-pack-datalist">` 를 제공하고, **성구 참조 자동완성**(`upload-verse-ref` 입력 시 한글 `고전` · 영문 `1cor`/`1 Corinthians` · 키 `1cor-2-12` · `시 119` 검색 → 최대 6건 `upload-verse-suggestion-{i}` · `role=listbox`/`option` · 각 후보 `data-verse-key`/`data-pack-code` · `고전 2:12 (성령)`/`1 Corinthians 2:12 (His Spirit)`/`1cor-2-12 · tms60-26` 표시)을 보여 주며, 후보를 탭하면 **1번에 `verseRef`(ko 는 정본 한글 reference · en/ja 는 englishReference) · `verseKey`(표준 키 배지 `upload-verse-key`) · `pack`(정본 `packCode` 예 `tms60-26`)** 을 채운다(선택한 `verseKey` 는 `trackStore.uploadTrack` 이 명시 키로 우선 저장 · 직접 수정하면 해제). 정본 인덱스가 로드돼 있고 입력한 `verseRef`/`verseKey` 가 371구절에 없을 때만 **부드러운 경고 배지** `upload-verse-warning` (`uploadVerseNotInIndex`: `정본 인덱스에 없는 구절이에요 (자유 곡은 그대로 올릴 수 있어요)`)를 띄우며 — **업로드 버튼은 절대 비활성화하지 않는다**(`disabled={busy || jacketCompressing}` 그대로 · 정본에 없는 구절도 그대로 업로드 성공).
  - 진행 상태(`upload-progress-media|jacket|lrc|doc` · `data-state=idle|working|done|skipped|failed`) → `createTrackUploadUrl`(Callable) → 세션 `uploadUrl` 로 1회 `PUT` → `tracks/{trackId}` `setDoc` → `onUploaded`.
  - 업로드 성공: 목록 맨 위 즉시 반영 · 자동 선택(자동 재생 없음 · `player.selectTrack(0, false)`) · 토스트 `uploadedToast`. 문서 생성 실패 시 `deleteTrackMedia` 로 고아 파일 정리 시도.
- **조회(플레이리스트 시트)**: 검색(제목 · 아티스트 · 앨범 · **메모** · lrcText) + 필터 칩 `전체 / 공개 / 내 곡 / 오디오 / 비디오`(`filter-*` · `aria-pressed` · 샘플은 공개·오디오로 취급) · `track-vis-{i}` 🌐/🔒 칩 · `track-video-chip-{i}` 🎬.
- **내 곡 관리 — 좌우 스와이프 액션 트레이(PR #16 · `SwipeTrackRow.tsx`)**: 내 Firestore 곡(작성자 본인)만 `track-swipe-{i}` 컨테이너(`--swipe-tray-w: 184px` · `overflow: hidden`) 안에 ① 행 앞 `.track-swipe-surface`(행 버튼 + `⋯` 버튼) ② 행 뒤 `.track-swipe-actions` 트레이(`track-own-actions-{i}` · `role=group` · 닫힘 시 `visibility: hidden` · `aria-hidden` · 버튼 `tabIndex=-1`)를 둔다. **`←` 스와이프**(8px 넘게 움직였을 때 `|dx| > |dy|`일 때만 가로 스와이프로 확정 · `touch-action: pan-y` 라 세로 스크롤은 브라우저에 양보 · Pointer capture 는 가로 확정 뒤에만) 로 트레이 폭의 40% 이상(또는 260ms 안 24px 이상 플릭) 끌면 열리고(`.is-open` → `translateX(-184px)`), `→` 스와이프·다른 행/같은 행 탭·목록 바깥 탭(검색·곡 수 등)으로 닫힌다 — 열림 상태는 `PlaylistTab` 의 `openId` 하나뿐이라 **동시에 최대 1행**. 데스크톱·접근성 폴백은 내 곡 우측 `track-more-{i}` `⋯` 버튼(44×44 · `aria-expanded` · `aria-controls="track-actions-{track.id}"` · `aria-label` `{title} 곡 관리 메뉴` · 키보드 Enter 로 토글). 트레이 버튼: `track-vis-toggle-{i}` — 공개 곡이면 `🔒 비공개` / 비공개 곡이면 `🌐 공개`(aria-label `visToggleToPrivate`/`visToggleToPublic` · `data-next` · `updateTrackVisibility` → `updateDoc` · 문서 갱신 실패 시 Storage 메타데이터 롤백 시도 · 전환 뒤 트레이는 열린 채 라벨이 바뀜) · `track-delete-{i}`(`🗑 삭제` 아이콘 버튼) → 트레이를 닫고 기존 `ConfirmDialog`(`confirm-dialog` · `confirm-cancel`/`confirm-ok`) → 확인 시 `deleteTrack`(`deleteDoc` 먼저 → `deleteTrackMedia` · `onTrackDeleted` 트리거 안전망). 타인 곡(권한 없는 곡)은 `⋯` 버튼도 트레이도 없고 스와이프를 무시한다. `prefers-reduced-motion: reduce` 는 `.track-swipe-surface`/`.track-swipe-actions`/`.swipe-action`/`.track-more-btn` 전환을 0.01ms 로 줄여 즉시 이동한다. `busyDocId` 가 맞는 곡은 트레이 버튼·`⋯` 비활성.
- **비공개 트랙 재생**: Storage 규칙상 비공개 파일은 작성자 본인만 읽으므로 Firestore 문서의 토큰 없는 `?alt=media` URL 을 직접 쓰지 않고, Storage SDK `getBlob(ref(path))`(인증) → object URL 로 재생·자켓 표시(App `resolvePrivateMedia` · `storagePaths`). 공개 트랙은 토큰 없는 `?alt=media` URL 그대로.
- **메모(`memo`)**: Firestore 트랙은 원곡 작성자만 `track-memo-input` → `updateDoc({ memo })`(≤2,000자 · `trackMemoTooLong`) · 다른 사람은 `track-memo-readonly` 읽기 전용. **로컬 샘플 트랙은 기존 `dmp_memos_v1` 미리보기 메모 그대로**(`memo-input` · `memo-save-btn` · `memo-list` · `memo-delete`).
- **YouTube형 댓글(`TrackComments.tsx` + `useTrackComments.ts`)**: 공개 Firestore 트랙에서만 — `query(orderBy('createdAt','desc'), limit(20))` 실시간 최신 창 + `startAfter` 커서 `comments-more`(더 보기) · 로그인 작성(`comment-input`/`comment-submit` 1~1,000자) · 본인 댓글 수정(`comment-edit-btn`/`comment-edit-input`/`comment-edit-save`) · 삭제 2번 눌러 확인(`comment-delete-btn` → `정말 삭제?`) · 원곡 작성자는 타인 댓글 삭제 가능 · 비로그인 `comments-login-btn` → AuthModal. 문서는 **정확히 5필드**(`authorUid` · `author` 1~30자 · `body` · `createdAt` · `updatedAt` = `serverTimestamp()`), 수정은 `author`·`body`·`updatedAt` 만. 비공개 트랙·샘플 트랙은 `comments-unavailable`(`data-reason=private|sample`) 안내.
- **영상 트랙**: `mediaType === 'video'` 이면 영상 스테이지가 기본(🎬 ↔ 🖼️ 전환 · 자켓 모드에서도 같은 주소를 `<audio>` 로 재생). 자켓 없는 트랙은 `jacket-empty` 플레이스홀더.

---

## 2. 트랙 데이터 스키마

### 2.1 클라이언트 `Track` (`src/types/dmp.ts`)

| 필드 | 타입 | 설명 |
|---|---|---|
| `id` | string | 로컬 샘플 `sample-john5-24-v4` · Firestore `fs-{docId}` |
| `docId?` | string | Firestore `tracks/{docId}` 문서 ID (firestore 트랙만) |
| `title` / `artist` / `album?` | string | 표시 메타 |
| `audioSrc` | string | 재생 URL — 공개 firestore 는 토큰 없는 `?alt=media`, **비공개는 인증 object URL(준비 전 빈 문자열)** |
| `jacketSrc` | string | 정사각 자켓 URL (비공개는 인증 object URL · 없으면 빈 문자열 → 플레이스홀더) |
| `videoSrc?` | string | MP4/WebM URL — 있으면 자켓↔영상 전환 칩 · `mediaType === 'video'` 면 영상 스테이지 기본 |
| `lrcText?` / `lrcUrl?` | string | LRC 원문(우선) 또는 파일 URL (업로드 문서에는 `lrc` 문자열도 저장) |
| `durationSec?` | number | 길이(초) |
| `source` | `'sample' \| 'firestore'` | 출처 |
| `createdAt?` | number | ms 타임스탬프(Firestore 정렬용) |
| `authorUid?` | string | `tracks/{docId}.authorUid` — 원곡 작성자 uid |
| `visibility?` | `'public' \| 'private'` | `tracks/{docId}.visibility` (샘플은 공개 취급) |
| `mediaType?` | `'audio' \| 'video'` | `tracks/{docId}.mediaType` (샘플은 audio) |
| `memo?` | string | `tracks/{docId}.memo` — 원곡 작성자 메모 (≤2,000자) |
| `isDark?` | boolean | PR #12 — 자켓 WCAG 상대 휘도 `< 0.45` → `true`. Firestore `tracks/{docId}.isDark` (선택 · 없으면 자켓 URL 로컬 폴백 분석) · 샘플 `false`(실측 0.7748) |
| `verseKey?` | string | PR #15 — 표준 성구 키(소문자 영문 약어-장-절 · 복수 절 `_`). 예 `1cor-2-12` · `1cor-2-12_13` · `tracks/{docId}.verseKey` |
| `verseRef?` | string | PR #15 — 성구 참조 표시. 예 `1 Corinthians 2:12` · `tracks/{docId}.verseRef` |
| `pack?` | string | PR #15 — 팩 이름(선택). 예 `tms60-26` · `tracks/{docId}.pack` |
| `originalFileName?` | string | PR #15 — 업로드한 미디어 원본 파일명(선택 · ≤200자). 예 `dbt60-2026-12-29-tms60-26-1cor2-12.mp3` · `tracks/{docId}.originalFileName` |
| `storagePaths?` | `{ media?, jacket?, lrc? }` | 업로드한 Storage 객체 경로 (`music/{uid}/{trackId}/…`) — 비공개 재생용 |

`TrackComment` (`src/types/dmp.ts`): `{ id, authorUid, author, body, createdAt: number \| null, updatedAt: number \| null }`.

### 2.2 Firestore `tracks/{trackId}` 문서 필드 (HQ PR #52 규칙 정본 — `firebase/firestore.rules`)

**필수**: `authorUid`(= `request.auth.uid`) · `title`(1~120자) · `visibility`(`'public' | 'private'`) · `mediaType`(`'audio' | 'video'`) · `createdAt`(`serverTimestamp()`).
**선택**: `memo`(≤2,000자) · `durationSec`(0~86400) · `artist` · `album` · `audioUrl` · `videoUrl` · `jacketUrl` · `lrc`(문자열) · `lrcUrl` · `storagePaths` · **`isDark`**(PR #12 · boolean · 규칙 `hasOnly` 없음 → `firestore.rules` 변경 0건 — 2026-12-28 기존 3곡 백필 완료: `Revelation 3:20` 0.7896 false · `John 1:12` 0.0007 true · `안쪽의 등불` 0.6284 false) · **PR #15 `verseKey` · `verseRef` · `pack` · `originalFileName`**(모두 string · 규칙 `hasOnly` 없음 → `firestore.rules` 변경 0건 — 2026-12-29 공개 6곡 백필 완료: `1Cor2:12` → `1cor-2-12`/`1 Corinthians 2:12` · `조용히 건네받은 것` → `1cor-2-12`/`1 Corinthians 2:12`/`tms60-26` · `1John 5:13` → `1john-5-13`/`1 John 5:13` · `안쪽의 등불` → `1cor-3-16`/`1 Corinthians 3:16`/`tms60-25` · `John 1:12` → `john-1-12`/`John 1:12` · `Revelation 3:20` → `rev-3-20`/`Revelation 3:20`).
**읽기**: `visibility != 'private'` 또는 `authorUid == auth.uid` · **쓰기**: 로그인한 작성자 본인만(작성자 변조 금지).
복합 인덱스 2종(`READY`): `visibility ASC, createdAt DESC` · `authorUid ASC, createdAt DESC`.

### 2.2.1 내부 공급원 버전 `meta/publicTracks` (2026-12-29 지시 · PR #15)

- DMP 에 추가/변경(업로드 · 공개 범위 전환 · 삭제)이 있을 때 **내부 공급원 버전(`version`)을 올린다**. 문서: `meta/publicTracks` → `{ version: int ≥ 1, count: 공개 트랙 수, updatedAt: serverTimestamp }`.
- **클라이언트 직접 쓰기 불가**: `firebase/firestore.rules` 에 `meta/*` 규칙이 없다(규칙에 없는 경로는 기본 거부 — 클라이언트 읽기/쓰기 모두 불가 · **`firestore.rules` 는 이 PR 에서 절대 건드리지 않는다**). 앱 클라이언트는 `meta/publicTracks` 를 읽거나 쓰지 않는다.
- **역할 분담(설계)**: ① 1회성 점검/백필은 Admin SDK 스크립트가 한다(2026-12-29 기존 공개 6곡 백필에서 문서가 없어 **생성 `version: 1` · `count: 6` · `updatedAt: serverTimestamp`** — 있으면 `version + 1`). ② 앞으로의 자동 bump 는 **HQ 서버 트리거 `onDocumentWritten('tracks/{trackId}')`**(`pickle-prjs-dash-board/functions` · Admin 권한은 규칙을 우회)가 곡 쓰기와 **원자적으로** `meta/publicTracks.version` 을 +1(공개 곡 수 `count` 재계산 · `updatedAt` 갱신)하는 몫이다 — HQ 후속 작업이며 이 DMP PR 은 규칙·Functions 를 바꾸지 않는다.

### 2.3 `tracks/{trackId}/comments/{commentId}` 문서 필드 (YouTube형 · 정확히 5필드)

`authorUid` · `author`(1~30자) · `body`(1~1,000자) · `createdAt` · `updatedAt`(Timestamp · `serverTimestamp()`).
공개 트랙(`visibility != 'private'`)에서만 읽기·작성 · 수정은 댓글 작성자 본인(`author`·`body`·`updatedAt` 만) · 삭제는 댓글 작성자 또는 원곡 작성자.

### 2.4 Cloud Functions (`asia-northeast3` · `httpsCallable`)

| 이름 | 입력 | 동작 |
|---|---|---|
| `createTrackUploadUrl` | `{ trackId, fileName, contentType, sizeBytes, visibility }` | GCS resumable 세션 `uploadUrl` · `{ path, method:'PUT', headers }` 반환 → 클라이언트가 1회 `PUT` |
| `updateTrackVisibility` | `{ trackId, visibility }` | `music/{uid}/{trackId}/` 전체 `customMetadata.visibility` 동기화 |
| `deleteTrackMedia` | `{ trackId }` | 작성자 본인 확인 후 `music/{uid}/{trackId}/` 삭제 |
| (트리거) `onTrackDeleted` | `tracks/{trackId}` 삭제 | 고아 파일 자동 정리 |

허용 contentType: `audio/mpeg|audio/mp3`(mp3) · `audio/mp4|audio/x-m4a`(m4a) · `video/mp4`(mp4) · `video/webm`(webm) · `image/webp|jpeg|png` · `text/plain`(.lrc/.txt). 크기 한도: 미디어 5MB · 자켓 2MB · 가사 64KB. `trackId` `^[A-Za-z0-9_-]{4,80}$` · `fileName` `^[A-Za-z0-9._-]{1,120}$`.

### 2.5 저장소 키

| 키 | 내용 |
|---|---|
| `daily-music-player:theme` | `light` \| `dark` (수동 기본 테마 — 자동 전환은 덮어쓰지 않음) |
| `daily-music-player:auto-jacket-theme` | PR #12 `1` \| `0` — 자켓 테마 자동 전환 (저장값 없으면 기본 ON) |
| `daily-music-player:lang` | `ko` \| `en` \| `ja` |
| `daily-music-player:font-v1` | 글씨체 id (`gaegu` 기본) |
| `dmp:font-size-step` | `0..3` (기본 1 = +2px) |
| `dmp_i18n_v1` | i18n 캐시(정적 JSON 최신 사본) |
| `dmp_tracks_meta_v1` | PR #14 비행기 모드 오프라인 메타 스냅샷 `{ v:1, savedAt, tracks: Track[] }` — Firestore `tracks` 조회 성공(`status === 'ok'`) 시 **`visibility === 'public'` 곡만** 경량 메타(`id · docId · title · artist · album · audioSrc · jacketSrc · videoSrc · lrcText · lrcUrl · durationSec · source · createdAt · authorUid · visibility · mediaType · memo · isDark · storagePaths`)로 저장 · 비공개(`private`) 곡은 절대 저장/복원하지 않음 · 실패/오프라인/타임아웃(또는 오프라인 빈 응답) 시 복원, 스냅샷도 없을 때만 `SAMPLE_TRACKS` 폴백 · 파싱 실패 · `QuotaExceededError` 는 try/catch 무시 · 복원 직전 `hydrateSnapshotMedia` 가 IndexedDB `dmp_media_cache_v1` 의 캐시된 오디오·자켓·가사 blob 을 메모리 Map 으로 올려(네트워크 0회) 캐시 곡 `blob:` 재생 · 공개 목록 갱신(업로드 · 공개 범위 전환 · 삭제 · 메모)마다 최신화 |
| `dmp_memos_v1` | 로컬 샘플 트랙 미리보기 메모 `{ [trackId]: Memo[] }` (샘플 전용 · Firestore 트랙 메모는 `tracks/{id}.memo`) |
| `dmp_verse_index_v1` | PR #17 DBT60 정본 `verse-index.json` 캐시(전체 JSON · `version` 비교 — 같으면 유지 · 다르면 갱신 · 404/오프라인 시 이 캐시 또는 `null` 로 조용히 폴백 · 약 80KB) |
| (IndexedDB) `dmp_media_cache_v1` | PR #7 · PR #9 미디어 캐시 — DB version 1 · object store `media`(`keyPath: 'key'` · index `lastUsedAt`) · 키 `${track.source}:${track.id}|${track.updatedAt ?? ''}|${kind}`(`audio`/`jacket`/`lrc`) · 값 `{ key, trackId, kind, blob, size, contentType, lastUsedAt }` · `lrc` 는 URL 기반 가사(`lrcUrl`)만 `text/plain; charset=utf-8` Blob 으로 저장(인라인 `lrcText` 는 저장 안 함 · `getCachedLrcText`/`fetchAndCacheLrc` · 캐시 히트 시 네트워크 재요청 0회) · 최대 **150MB** 초과 시 오래된 순 LRU 삭제 · `blob:`/`data:` URL 저장 제외 · IndexedDB 불가·CORS·네트워크 오류는 원본 URL 폴백 · `evictTrackMedia` 는 `trackId` 가 같은 `audio · jacket · lrc` 3종 레코드를 함께 삭제 |

## 3. 로컬 샘플 트랙 (`public/samples/`)

| 파일 | 크기 | 비고 |
|---|---|---|
| `public/samples/audio/john5-24-v4.mp3` | 3,669,440 B (192 kbps · 48 kHz) | 《건너온 아침》 v4 — 2026-12-27 말씀 루틴 노래 (mp3 원본 그대로) |
| `public/samples/jackets/john5-24-v4.webp` | 36,084 B (1024×1024) | `downloads/jacket-2026-12-27-john5-24-v4.png`(1.09 MB)을 가볍게 WebP q84 로 변환 |
| `public/samples/lyrics/john5-24-v4.lrc` | 978 B · 28줄 | `downloads/gospel-2026-12-27-john5-24-v4.lrc` 그대로 |

- `src/lib/samples.ts` `SAMPLE_TRACKS` 가 `${import.meta.env.BASE_URL}samples/...` 경로로 참조. **첫 실행 즉시 재생 가능한 기본 트랙**이며, Firestore `tracks` 가 비어 있거나 읽을 수 없으면 언제나 이 트랙으로 폴백한다.
- Service Worker `CORE_ASSETS` 에는 샘플 MP3 를 넣지 않는다(용량) — 필요할 때 Cache-First 로 캐시. `Range` 요청은 SW 바이패스.
- 앱 아이콘(`public/icon-512.png` · `icon-192.png` · `apple-touch-icon.png` · `favicon-32.png`)은 피치 헤드폰 턴테이블 요정 아이콘(`downloads/dmp-icon-option-1.png`, 1024×1024 RGB)을 Pillow LANCZOS 로 리사이즈해 2026-12-27 PR #2 에서 교체했다(이전 아이콘은 자켓 크롭). `og:image`·`twitter:image` 도 `icon-512.png` 를 가리킨다.

---

## 4. 소스 구조

```
index.html                 엔트리 · PWA meta · 첫 페인트 테마 스크립트
data/daily-music-player_i18n.json   UI 문자열 정본 (ko/en/ja)
public/{sw.js, manifest.webmanifest, icon-*, samples/**}
src/
  main.tsx                 createRoot + CSS 로드 + SW 등록
  App.tsx                  상태 조합 · 시트/모달 · 토스트 · Firestore 조회 트리거(300ms 뒤 1회) · PR #14 스냅샷 복원/저장
  types/dmp.ts             공용 타입
  lib/firebase.ts          Firebase(동적 import · getFirebase) — Auth 흐름 + Firestore tracks 읽기(visibility/authorUid 복합 인덱스) + 오류코드 i18n 매핑
  lib/trackStore.ts        Step 2 쓰기 — 업로드(createTrackUploadUrl → PUT → setDoc) · 공개 범위 · 삭제 · 메모 · 비공개 getBlob 재생 · 검증 상수
  lib/lrc.ts               .lrc 파싱 · 활성 줄 이진탐색 · formatTime · parseLengthTag
  lib/samples.ts           SAMPLE_TRACKS
  lib/trackSnapshot.ts     PR #14 오프라인 메타 스냅샷(`dmp_tracks_meta_v1`) — saveTracksMetaSnapshot(공개 곡만) · loadTracksMetaSnapshot(공개만 · 손상 무시) · hydrateSnapshotMedia(IndexedDB 캐시 → 메모리 Map)
  lib/mediaCache.ts        PR #7 · PR #9 IndexedDB 미디어 캐시(`dmp_media_cache_v1` · `audio`/`jacket`/`lrc` 3종) — getCachedMediaUrl · fetchAndCacheMedia · getCachedLrcText · fetchAndCacheLrc · prefetchTrackMedia · evictTrackMedia · getCacheStats · peekCachedMediaUrl · peekCachedLrcText(동기 lookup)
  lib/imageCompress.ts     PR #8 자켓 이미지 클라이언트 WebP 자동 압축 — compressJacketImage(maxEdge 1024 · quality 0.82 · maxInputBytes 10MB) · compressedInfo
  lib/jacketTheme.ts       PR #12 자켓 밝기 분석 — analyzeJacketIsDark(File|Blob|HTMLImageElement) · analyzeJacketUrl(url) · JACKET_DARK_THRESHOLD 0.45 · WCAG 상대 휘도(64×64 캔버스) · 실패 시 null
  lib/verseIndexClient.ts  PR #17 DBT60 정본 verse-index.json 연동 — VERSE_INDEX_URL · local version 캐시(`dmp_verse_index_v1`) · normalizeVerseIndex · loadVerseIndex(타임아웃 5초 · 404/오프라인 폴백) · searchVerses(한글/영문/키 · 최대 6건) · findVerseInIndex(정본 매칭 · 오타 경고) · verseDisplayReference
  lib/verseRefParser.ts    PR #15 성구 참조 파서 — parseVerseRef(name|title|artist) → { verseKey, verseRef, pack } · parseDbt60Filename(name) → { date, pack, verseKey, verseRef } · BIBLE_BOOKS(66권 영문/한글 약어) · verseKeyOf() · 비성경 입력은 조용히 null(차단 없음)
scripts/test_verseRefParser.mjs   PR #15 파서 단위 테스트(esbuild 번들 → node · 33 checks · `npm run test:verse`)
  lib/appInfo.ts           APP_VERSION
  hooks/useI18n.ts         i18n(번들 + 캐시 + 정적 재조회)
  hooks/useTheme.ts        light/dark + PR #12 곡별 자켓 동적 테마(auto-jacket-theme · applyDynamicTheme · enterTrack · refreshTrackTheme · 수동 오버라이드 · data-theme-source)
  hooks/useFontSize.ts     글자 크기 4단계 (+2px 기본)
  hooks/useFontSelect.ts   글씨체 7종 · 손글씨 Bold 700
  hooks/useMusicPlayer.ts  재생 상태 머신(미디어 한 요소 · 반복/속도/영상 모드) — PR #7: goTo/ended 에서 `el.src`+`el.play()` 동기 실행 · `pendingAutoplayRef` 는 안전 폴백 · 다음 트랙 프리페치(audio · jacket · lrc 3종) · **PR #11: `resolveAudioSrc` 공개 http(s) 트랙 온라인 원본 HTTPS 우선(오프라인만 IndexedDB `blob:` 캐시 우선) · 비공개(빈 값·`blob:`·firestore private)는 기존 그대로 · `error`/`onPlayError` 시 `blob:` → 원본 http(s) 1회 자동 폴백(`fallbackTriedRef` · `usingVideo` 면 `videoSrc`) · 오류 상태 `play()` 재탭 시 `errorKey` 해제 + 원본 교체 + `load()` + `play()` 복구**
  hooks/useLyrics.ts       LRC 로드 — `lrcText` 인라인 즉시 파싱 · `lrcUrl` 은 PR #9 IndexedDB `lrc` 캐시(캐시 히트 시 네트워크 0회 · 없으면 fetch 후 `text/plain; charset=utf-8` Blob 저장) + 메모리 캐시
  hooks/useAuth.ts         Auth 상태 구독 + 동작 묶음
  hooks/useMemos.ts        로컬 미리보기 메모 (샘플 트랙 전용)
  hooks/useTrackComments.ts YouTube형 댓글(실시간 20건 창 · startAfter 더 보기 · 정확히 5필드 쓰기)
  components/Icons.tsx · Header.tsx · PlayerCard.tsx · LyricsPanel.tsx · BottomSheet.tsx ·
             PlaylistTab.tsx · SwipeTrackRow.tsx(PR #16 좌우 스와이프 액션 트레이 행) · MemoTab.tsx · MoreSheet.tsx · FontSelectModal.tsx · AuthModal.tsx · Toast.tsx ·
             UploadSheet.tsx · TrackComments.tsx · ConfirmDialog.tsx
  styles/dmp.css · font-size.css · font-select.css
```

- **Firestore 조회는 첫 페인트 뒤 500ms 지연 후 한 번만** 시도한다(`App.tsx`). 3.5초 타임아웃 · 실패는 조용히 무시(콘솔 에러 없음 — 단, 이 저장소 검증 환경에서 확인).
- Auth SDK 는 로그인 모달/초기화 시점에만 동적 import 된다. 초기 세션 복원(`initAuth`)은 `useAuth` 가 마운트 시 호출한다.

---

## 5. 검증 기준 (390×844)

- `npm run typecheck` 0 errors · `npm run build` PASS · `dist/sw.js` 의 `CACHE_NAME` 이 `dmp-\d{8}-\d{6}-…` 자동 스탬프.
- 390×844 Playwright: 자켓 로드 · `.lrc` 28줄 렌더 · 활성 줄/자동 스크롤/줄 탭 점프 · 재생/일시정지 · 시크 · 반복 3단계 · 속도 3단계 · 플레이리스트 검색 · 메모 저장/새로고침 유지/삭제 · 로그인 모달 · 더보기(테마·글자 크기·글씨체·언어) · 라이트/다크 · 가로 넘침 0px · 세로 페이지 스크롤 0(`scrollHeight == 844`) · 콘솔/페이지 에러 0.
- 대표 스크린샷: `downloads/dmp-pr1-light-390.png`, `downloads/dmp-pr1-dark-390.png`.
- **Step 2(PR #2) 로컬 Playwright 390×844(`/workspace/_dmp_pr2_verify.py`)**: 게스트(실제 네트워크) + 로그인 스텁(Firebase 모듈 스텁: 메모리 Firestore/Storage/Functions) 135 checks PASS · 업로드 시트 검증/진행(done·skipped)/PUT 3건/문서 필드(필수·선택·storagePaths·durationSec)/자동 선택 · 필터 5종 · 검색(메모 포함) · 메모 저장(≤2,000 검증) · 댓글 20건 페이지→더 보기 25건 · 작성(5필드·serverTimestamp)/수정/삭제 · 원곡 작성자 타인 댓글 삭제 · 공개↔비공개(문서·칩·댓글 섹션) · 삭제 확인 다이얼로그 · 비공개 트랙 `getBlob` 재생(blob URL) · 다크 · 3언어(ko/en/ja) · 가로 넘침 0px · 세로 페이지 스크롤 0 · 콘솔/페이지/HTTP(≥400) 에러 0.
- 대표 스크린샷: `downloads/dmp-pr2-upload-390.png`, `downloads/dmp-pr2-comments-390.png`.
- **PR #3 로컬 Playwright 390×844(`/workspace/_dmp_pr3_verify.py`)**: `.txt` 가사 선택(`Revelation3_20_Gospel.txt`) 통과·`.txt` 업로드는 서버에 `lyrics.lrc`(`text/plain`)로 PUT · 타임스탬프 있는/없는 `.txt` 파싱 · 일반 텍스트 가사 `data-state="plain"` 표시 · 라벨/힌트 `.lrc / .txt`(ko/en/ja) · 64KB 초과·확장자 오류 · 가로 넘침 0px · 콘솔/페이지 에러 0. 스크린샷 `downloads/dmp-pr3-txt-lyrics-390.png`.
- **PR #4 로컬 Playwright 390×844(`/workspace/_dmp_pr4_verify.py`)**: 73 checks PASS · 풀블리드 `player-bg-img` 기하(card 대비 1px 테두리 안쪽까지 덮음 · `object-fit: cover`) · `.jacket-frame`/`.jacket-aura` 0개 · 스크림 · 재생 breathing · `prefers-reduced-motion: reduce` 꺼짐 · 재생/시크/반복/속도 회귀 · 대비 16요소 × 5자켓(흰·검은·남색·어두운 글로우·샘플) × 라이트/다크 = 160 측정 전부 ≥4.5:1(최저 12.39:1) · 자켓 없음/영상 모드 폴백(스텁) · `lyrics-hint` 1줄(ko/en/ja/+6px) · i18n v4 · 넘침 0px · 콘솔/페이지/HTTP 에러 0. 스크린샷 `downloads/dmp-pr4-bg-light-390.png` · `downloads/dmp-pr4-bg-dark-390.png` · `downloads/dmp-pr4-bg-darkjacket-390.png` · `downloads/dmp-pr4-bg-nojacket-390.png`.
- **PR #7 로컬 Playwright 390×844(`/workspace/_dmp_pr7_verify.py`)**: 47 checks PASS · IndexedDB `dmp_media_cache_v1` 생성(v1 · store `media` · index `lastUsedAt`) · 샘플 오디오/자켓 Blob 저장(count 2 · 3,705,524 B) · `<audio>` 상시 마운트(같은 DOM 노드 · `playsInline`) · 캐시된 Blob Object URL 로 다음 곡 동기 전환(클릭 같은 태스크에서 `play()` — delta 0.4ms) · goTo/다음/이전/반복 one·all ended 재시작 · 넘침 0px · 콘솔/페이지/HTTP 에러 0. 스크린샷 `downloads/dmp-pr7-cache-390.png`.
- **PR #8 로컬 Playwright 390×844(`/workspace/_dmp_pr8_verify.py`)**: 51 checks PASS · **`dbt60-2026-12-28-tms60-25-1cor3-16.png` 1,515,882 B(1024×1024) → WebP 105,466 B(103 KB · 93% 절감 · 1024×1024)** — PUT body 실측(PIL `WEBP`) · `createTrackUploadUrl` `jacket.webp` · `image/webp` · `sizeBytes` 105,466 · 표시줄 `dbt60-2026-12-28-tms60-25-1cor3-16.png · 1.4 MB → 103 KB`(긴 이름 줄바꿈 · 잘림 0) · 압축 중 `→ 압축 중…`·제출 비활성·`aria-busy=true` · 2048×2048 PNG(4,492,647 B) → 1024×1024 WebP 90,056 B(98% 절감) · 작은 WebP(36,084 B · 1024px) 그대로(스킵) · >10MB `uploadErrJacketSourceSize` · 비이미지 `uploadErrJacketType` · WebP 인코딩 미지원(toBlob → PNG) → 원본 유지(>2MB `uploadErrJacketSize`) · 결과가 원본보다 큼 → 원본 유지 · race(압축 중 닫힘 · A→B 재선택) · i18n v5 243키 × ko/en/ja · 넘침 0px · 콘솔/페이지/HTTP 에러 0. 스크린샷 `downloads/dmp-pr8-compress-390.png`.
- **PR #9 로컬 Playwright 390×844(`/workspace/_dmp_pr9_verify.py`)**: 33 checks PASS · IndexedDB `dmp_media_cache_v1` `media` store 에 **`audio · jacket · lrc` 3종** — 게스트 샘플 3건 · 3,706,502 B(`audio` 3,669,440 B · `jacket` 36,084 B · `lrc` 978 B · `text/plain; charset=utf-8` · 28줄) · 첫 로드 lrc 네트워크 1회 → 새로고침 + lrc URL 차단 시 요청 0회로 가사 28줄 표시 · 스텁 4곡: 다음 곡 프리페치 3종(`audio·jacket·lrc`) · 인라인 `lrc` 곡은 중복 저장 0 · 캐시 히트 전환 시 재요청 0회 · lrc URL 전체 차단 후 새로고침에도 0회 · 내 곡 삭제(UI) → `evictTrackMedia` 로 C 3건→0건(다른 곡 6건 보존) · 넘침 0px · 콘솔/페이지/HTTP 에러 0. 스크린샷 `downloads/dmp-pr9-cache-390.png`.
- **PR #11 로컬 Playwright 390×844(`/workspace/_dmp_pr11_verify.py`)**: 34 checks PASS · 콘솔/페이지/HTTP 에러 0 · 넘침 0px · 게스트(외부 Firebase 차단 → 샘플 폴백): i18n v6 유지(243키 × ko/en/ja) · IndexedDB `audio · jacket · lrc` 3종 캐시(3,706,502 B) · 캐시가 있어도 온라인 공개 트랙 `<audio src>` 는 원본 샘플 URL(blob: 아님) · repeat all ended 재시작 · 공개 3곡 스텁(온라인): `ended → next → next → wrap(goTo 0)` **2바퀴(6전환)** 모두 원본 URL 유지·에러 0 — wrap 직전 첫 곡 `audio` blob 이 이미 캐시(prefetch 유지) · 3곡 모두 `audio · jacket · lrc` 3종 캐시(12건) · 강제 `blob:` 주입 error → 원본 http로 **1회 자동 폴백** + errorKey 없음 + 재생 진행 · 같은 트랙 2번째 blob 오류는 자동 폴백 없이 `playerError` → ▶ 클릭 시 errorKey 해제 + 원본 교체 + `load()` + `play()` 복구 · 비공개 스텁: Storage `getBlob` blob: URL 정상 재생(회귀 0) · blob 오류 시 http 폴백 없음 · ▶ 후에도 동일 blob src 유지 · 오프라인 시뮬레이션(`navigator.onLine === false`): IndexedDB `blob:` 캐시로 다음 곡 전환·재생 · 영상 모드 스텁(`usingVideo`): `<video>` 강제 blob 오류 → `videoSrc` 원본으로 1회 자동 폴백 후 재생. 스크린샷 `downloads/dmp-pr11-repeat-ok-390.png`.
- **PR #10 로컬 Playwright 390×844(`/workspace/_dmp_pr10_verify.py`)**: 23 checks PASS · 미디어 업로드 한도 `MEDIA_MAX_BYTES` **5MB**(`5 * 1024 * 1024` · 번들 `5*1024*1024` 실측) · 업로드 시트 힌트 `MP3 · M4A · MP4 · WebM · 최대 5MB` · 5MB + 1B(5,242,881 B) → `uploadErrMediaSize`(`음악·영상 파일은 5MB 이하만 올릴 수 있어요.`) · 제출 차단(`createTrackUploadUrl` 0 · PUT 0 · 오류 토스트) · 5MB 정확히(5,242,880 B) → `createTrackUploadUrl` `sizeBytes` 5,242,880 · PUT body 5,242,880 B · 문서 생성 · `곡을 올렸어요!` · 자동 선택 · i18n v6(243키 × ko/en/ja · `uploadErrMediaSize` 5MB 3언어) · 넘침 0px · 콘솔/페이지/HTTP 에러 0. 스크린샷 `downloads/dmp-pr10-5mb-390.png`.
- **PR #14 로컬 Playwright 390×844(`/workspace/_dmp_pr14_verify.py`)**: **66 checks PASS** · 콘솔/페이지/HTTP 에러 **0** · 가로 넘침 **0px** · **A(온라인 1회 · SW 허용)**: 라이브 공개 6곡(1Cor2:12 최신) 정상 로드 · `samples/*` 요청 0건 · `localStorage.dmp_tracks_meta_v1` = `{v:1, savedAt, tracks: 공개 6곡}`(9,654 B · `private` 문자열 0건 · `visibility='public'` × 6 · `isDark`/`lrcText`/`durationSec`/`authorUid` 라이브와 일치 · 필수 필드 누락 0) · track 5→0 선택으로 track 0/1 오디오·자켓 IndexedDB 캐시(3,213,017+923,197 B · 2,399,084+129,550 B) · SW `dmp-20261228-231409-cfbdaf9` 활성 후 온라인 새로고침 유지. **B(비행기 모드 · 같은 컨텍스트 `set_offline(True)` + reload)**: SW 캐시로 앱 셸 로드 · 452ms 만에 스냅샷 6곡 복원(샘플 아님 · 샘플 칩 0) · `data-theme=light`(isDark=false 자동) · 캐시 자켓 `blob:` 표시 · `<audio src>` = IndexedDB `blob:` · 가사 28줄(스냅샷 `lrcText`) · 출처 칩 `data-source="offline"` `오프라인 저장본` · 재생 `readyState=4 · currentTime>0.15 · playing` · 다크 곡 `조용히 건네받은 것` 선택 → `data-theme=dark`·`blob:` 재생·가사 36줄 · 미캐시 곡도 스냅샷 메타·가사 표시 · 콘솔 원문 에러 0 · 페이지 에러 0. **C(스냅샷 없음 오프라인)**: 실오프라인 `localStorage.clear()`+reload → 샘플 폴백 표시(플레이리스트 1곡 · `sample`) · Firestore 차단(타임아웃 4.0s) → 샘플 재생 정상 · 손상 JSON → 파싱 실패 무시 샘플 폴백 · 스냅샷에 private 혼입 시 복원 제외(공개 1곡만 · `Private Secret Track` 미노출) · i18n v8 249키 × ko/en/ja. 스크린샷 `downloads/dmp-pr14-offline-390.png`(오프라인 복원) · `downloads/dmp-pr14-online-390.png` · `downloads/dmp-pr14-offline-nosnapshot-390.png`.
- **PR #12 로컬 Playwright 390×844(`/workspace/_dmp_pr12_verify.py`)**: **56 checks PASS** · 콘솔/페이지/HTTP 에러 **0** · 가로 넘침 **0px** · 게스트(샘플 트랙 · 외부 Firebase 차단 폴백): i18n v7 248키 × ko/en/ja(새 키 5종 `jacketThemeDark`·`jacketThemeLight`·`menuAutoJacketTheme`·`autoThemeOn`·`autoThemeOff`) · 샘플 `isDark:false` → 라이트 자동(`data-theme-source=auto` · `localStorage` 기본 테마 무변경 · auto 키 기본 ON) · 전환 실측(html/body/.player/.lyrics/.dock/.theme-fade-layer/.orb/.player-glass-panel 0.65s · `.player-bg-img` opacity 0.65s + transform 0.9s · `.dock-btn` 0.12s transform 유지) · CSS keyframes `dmp-jacket-fade-in`/`dmp-jacket-fade-out` · `.theme-fade-layer`·`.player-bg-img.is-leaving/.is-entering`·`.switch-btn`·`.jacket-theme-badge` 규칙 존재 · 더보기/헤더 수동 토글 · `prefers-reduced-motion` 0.01ms·animation none. 스텁 4곡: `ended(finished)`로 light→dark 자동 전환 + 자켓 크로스페이드(prev is-leaving + active is-entering, keyframes running) · 다크 곡에서 수동 ☀️ → 라이트 유지(오버라이드, 0.8s·play 후에도 유지) · next→legacy(`isDark: undefined`) 자켓 로컬 WCAG 분석 12ms 다크 적용·오버라이드 해제 · 더보기 스위치 role=switch(기본 ON·ko/en/ja 라벨) OFF 시 곡 전환해도 테마 고정·ON 복귀 즉시 현재 곡 적용 · 더보기 테마 버튼 수동도 wrap 곡 전환에서 해제 · 업로드 배지 `🌙 다크`(luminance 0.0062)/`☀️ 라이트`(0.7671) 행·뷰포트 내 잘림 0 · 업로드 문서 `isDark` boolean 저장(다크 true · 라이트 false · 자켓 없음 필드 없음) · 업로드 대기 선택 시 동적 테마 · 스크린샷 `downloads/dmp-pr12-light-390.png` · `downloads/dmp-pr12-dark-390.png`.
- **PR #5 로컬 Playwright 390×844(`/workspace/_dmp_pr5_verify.py`): 56 checks PASS · 검정 스크림(`rgba(7,9,18)` · `.player-bg-scrim`) 전면 제거(로드 CSS 원문 포함) · `player-bg-img` `object-fit: cover` · `object-position: center` · 상단 stage 덮개 0 · 유리판 `.player-glass-panel`(flex column · 22px · 1px 테두리 · `backdrop-filter: blur(14px) saturate(140%)` + `-webkit-` 짝) · 라이트 `rgba(255,250,244,0.64)` + `#241c14` / 다크 `rgba(28,32,54,0.56)` + `#f7f3eb` · 메타/시크바/컨트롤 패널 내부 · 재생 breathing·시크·반복·속도 회귀 · 자켓 없음/영상 모드 폴백(스텁 · `.player-track-group` `display: contents`) · `lyrics-hint` 1줄(기본/+6px) · 넘침 0px · 세로 스크롤 0 · 콘솔/페이지/HTTP 에러 0. 스크린샷 `downloads/dmp-pr5-glass-light-390.png` · `downloads/dmp-pr5-glass-dark-390.png` · `downloads/dmp-pr5-glass-darkjacket-390.png`. 참고 대비 측정: 샘플 라이트 16요소 전부 ≥4.5:1(최저 4.69:1) · 다크(유리 0.56)는 밝은 자켓 위에서 작은 글자 2.6~3.7:1(제목 21px bold 3.69:1 — 큰 글자 AA 3:1 충족) — 투명 유리 설계의 트레이드오프.

- **PR #15 로컬 Playwright 390×844(`/workspace/_dmp_pr15_verify.py`)**: **45 checks PASS / 0 FAIL** · 콘솔/페이지/HTTP 에러 **0** · 가로 넘침 **0px** · 단위 테스트 `node scripts/test_verseRefParser.mjs` **33 passed / 0 failed** · i18n v9 256키 × ko/en/ja(새 키 7종) · 라이브 공개 6곡 `verseKey`/`verseRef`/`pack` 일치 6/6 · `meta/publicTracks` v1 · count 6 · updatedAt 존재 · 스텁 업로드 5건: ① `dbt60-2026-12-29-tms60-26-1cor2-12.mp3` → 자동 프리필 `1 Corinthians 2:12` · `tms60-26` · 배지 `표준 키: 1cor-2-12` → 문서 `verseKey`/`verseRef`/`pack`/`originalFileName` 저장 ② 제목 `1 Corinthians 3:16` 자동 파싱 → 비성경 `song.mp3` 통과(오류 0) → 직접 수정 `고전 3:16` · `custom-pack` 그대로 저장(파생 `verseKey` `1cor-3-16`) ③ `IMG_1234.mp3` 빈 값 통과 → 아티스트 `몽글 · John 1:12 · tms60-99` 자동 파싱 ④ 제목보다 파일명 우선(`dbt60-…-1cor3-16.mp3` → `1 Corinthians 3:16` · `tms60-25`) · 사용자가 빈 값으로 지우면 문서에 `verseKey`/`verseRef`/`pack` 없음 · `originalFileName` 유지 ⑤ 비성경 파일·제목 → 업로드 성공(절대 차단 없음) · 문서에 성구 필드 없음 · 백필 결과 JSON — 6곡 applied · 다른 필드 무변경 · 스킵 0 · 실패 0 · `meta/publicTracks` 생성 v1 count 6 verified. 스크린샷 `downloads/dmp-versekey-upload-390.png`.

- **PR #17 로컬 Playwright 390×844(`/workspace/_dmp_pr17_verify.py`)**: **72 checks PASS / 0 FAIL** · 콘솔/페이지/기타 HTTP 에러 **0** · 가로 넘침 **0px** · 단위 `node scripts/test_verseRefParser.mjs` 33 passed/0 failed + `verseIndexClient` node 검증(normalize 371구절·4팩 · `고전 2:12` → `1cor-2-12|tms60-26|고전 2:12 (성령)` · `1cor` 최대 6건 `1cor-3-16`/`1cor-2-12`/`1cor-15-58` 우선 · `1 Corinthians`/`시 119`/`고린도전서 2:12`/`1cor-2-12` · `1Cor99:99` 0건 · version 캐시 va 유지/vb 갱신 · 404/오프라인 폴백) · i18n v11 261키 × ko/en/ja(신규 키 3종) · RTDB v11 일치. 스텁(mock 371구절 주입): 팩 칩 4종(tms60·tms180·psalms100·custom · 라벨+구절 수 · 탭 시 `pack` 입력 · `aria-pressed`) · `고전 2:12` 후보 1건(한글/영문/키·packCode) → 탭 1번 `verseRef` `고전 2:12 (성령)` · `pack` `tms60-26` · 표준 키 `1cor-2-12` · `1cor`/`1 Corinthians` 6건 · `시 119` → `ps-119-9` · `고린도전서 2:12` → `1cor-2-12` · `1Cor99:99` 후보 0건 → 경고 배지(한국어 원문) + 업로드 버튼 활성 유지 → 그대로 업로드 성공(문서 `verseKey` `1cor-99-99` · `verseRef` `1Cor99:99`) · 자동완성 선택 문서 저장(`1cor-2-12` · `고전 2:12 (성령)` · `tms60-26` · 파일 선택 후에도 표준 키 유지) · `dbt60-…-1cor3-16.mp3` 자동 프리필은 정본 일치로 경고 0 · 시트 재열기 fetch 0 · en/ja 문구·aria·englishReference 선택 · 같은 version 캐시 유지 / 다른 version 갱신 / 404+캐시 유지 · 캐시 없는 404·abort(오프라인) → 칩/추천/경고 0 · 기존 수동 입력·파서 프리필·업로드 그대로 동작. 스크린샷 `downloads/dmp-verse-autocomplete-390.png` · `downloads/dmp-verse-warning-390.png`.
- **PR #16 로컬 Playwright 390×844(`/workspace/_dmp_pr16_verify.py`)**: **73 checks PASS / 0 FAIL** · 콘솔/페이지/HTTP 에러 **0** · 가로 넘침 **0px** · i18n v10 258키 × ko/en/ja · RTDB `/i18n/daily-music-player` v10 일치. 닫힘 기본 상태: own 곡 5개 트레이 모두 `visibility: hidden` · 옛 `.own-action-btn` 0개 · own 행 높이 = 타인 행 높이 = 66px · 시트 뷰포트에 **6곡 전체 + 7번째 일부** 표시 · own 에만 `⋯` 44×44(`aria-expanded=false`). `←` 스와이프(-140px) → `.is-open` · `translateX(-184px)` · 트레이 visible·opacity 1 · `🔒 비공개`(`aria-label` `🔒 비공개로 바꾸기` · `data-next=private`) · `삭제`(아이콘) · 버튼 높이 58px ≥ 44 · `aria-controls=track-actions-fs-t-own-1` · 열린 행 1개 → `→` 스와이프(+120px) 닫힘 · `⋯` 토글(열기/닫기 · 키보드 Enter) · 다른 행 `⋯` → 앞 행 닫히고 새 행만 열림(1행 유지) · 비공개 곡 라벨 `🌐 공개` · 다른 행/같은 행 탭 → 고르지 않고 트레이만 닫힘(시트 유지) · 바깥(곡 수 라벨·검색 입력) 탭 → 닫힘 · 타인 곡 `⋯` 0 · 트레이 0 · 합성 터치 `←` 스와이프 무시 · 합성 터치 PointerEvent(`pointerType: touch`) 로 `←` 열림 / `→` 닫힘 · 세로 우세(합성 터치 `dx 6 · dy 60`, 마우스 `dx 5 · dy 80`) 트레이 안 열림 · 공개→비공개 전환(문서 `visibility=private` · `updateTrackVisibility` · 라벨 `🌐 공개` · 행 칩 🔒 · 토스트) → 다시 공개 · 트레이 `삭제` → 기존 `ConfirmDialog`(제목·설명·취소·삭제) · 취소 → 곡 유지(10곡 · `deleteTrackMedia` 0) · 확인 → 문서 삭제 · `deleteTrackMedia(t-own-1)` · 9곡 · 토스트 `곡을 삭제했어요` · en `🔒 Private`/`Delete`/`Track actions for 1Cor2:12` · ja `🔒 非公開`/`削除`/`1Cor2:12 の曲メニュー` · `prefers-reduced-motion` 전환 0.00001s(일반 0.22s). 스크린샷 `downloads/dmp-swipe-closed-390.png`(닫힘 10곡 · 6곡+ 일부 표시) · `downloads/dmp-swipe-open-390.png`(row0 트레이 열림 `🔒 비공개`/`삭제`).

## 6. 다음 예정 (Step 3 후보)

- **HQ 후속(DMP 외 저장소)**: `meta/publicTracks` 자동 bump 을 위한 HQ Cloud Function 트리거 `onDocumentWritten('tracks/{trackId}')` 추가·배포(`pickle-prjs-dash-board/functions` · `version + 1` · 공개 곡 `count` 재계산 · `updatedAt` serverTimestamp · `firestore.rules` 변경 없음). DMP 클라이언트는 규칙상 `meta/*` 를 쓸 수 없다.

- 댓글 알림/답글 · 댓글 신고 · 트랙 좋아요(컬렉션·규칙 추가 필요).
- 업로드 영상 썸네일 자동 추출 · 대용량(>5MB) 업로드를 위한 분할 업로드.
- Firestore `tracks` 실시간 구독(onSnapshot)으로 다른 기기의 새 곡 즉시 반영.
- 문서 삭제 시 댓글 서브컬렉션 정리(트리거 확장 — 현재는 부모 문서만 삭제되어 댓글 문서가 남는다).
- GitHub Pages 활성화(Settings → Pages → Source: GitHub Actions)는 2026-12-27 저장소 소유자가 완료했다. 저장소의 **Default branch 는 `dev`** (빈 저장소에 dev 를 먼저 푸시해 GitHub 이 첫 브랜치를 기본으로 지정 · 삭제 불가) — 배포는 `main` 푸시 트리거라 동작에는 영향 없음.
- **Pickle GitHub App 에는 `workflows` 권한이 없다** — `.github/workflows/*` 를 바꾸는 커밋은 셸 `git push`·`gh api` 가 거부된다. 워크플로우 파일은 로그인된 브라우저(GitHub 웹 업로드 `/upload/main/.github/workflows`)로 올리고 `git pull` 로 맞춘다(2026-12-27 `d1924fb` 가 그 예).
