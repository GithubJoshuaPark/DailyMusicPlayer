# 🎧 Daily Music Player

> 자켓 이미지와 실시간 싱크 가사로 듣는 데일리 뮤직 플레이어 — **React 19 + Vite 6 + TypeScript 5.7**

- 라이브: https://githubjoshuapark.github.io/DailyMusicPlayer/
- 저장소: `GithubJoshuaPark/DailyMusicPlayer` (`main` 배포 · `dev` 작업 브랜치 → `dev → main` PR)

## 기능 (Step 1-B · Step 2 · PR #2 · PR #3 · PR #4 · PR #5 · PR #7 · PR #8 · PR #9 · PR #10 · PR #11 · PR #12 · PR #13 · PR #14 · PR #15 · PR #16 · PR #17 · PR #19 · PR #20 · PR #21 · PR #23 · PR #24 · PR #26 · 공유하기)

- 🔗 **공유하기 · OG 배너 · 딥링크** — 더보기 시트 `앱` 섹션의 **`공유하기`** 버튼(`more-share-btn`)으로 공개 곡은 곡별 동적 OG 카드(`https://asia-northeast3-joshua-24f46.cloudfunctions.net/dmpShareOg?track={docId}&lang={lang}`)를, 샘플·비공개 곡은 앱 기본 주소를 공유합니다. `navigator.share` 미지원 브라우저는 클립보드 복사 폴백 + `공유 링크를 복사했어요` 토스트. 공유 링크로 들어오면 `?track=` 딥링크가 해당 곡을 자동 선택하고, 기본 OG 이미지는 `public/og-image.png`(1200×630)입니다 · i18n v16(306키)

- ⚡ **양방향 프리페치 · IndexedDB 백그라운드 저장(PR #26)** — 첫 곡이 선택되면 다음 곡(`+1`)뿐 아니라 **이전 곡(`-1`, 첫 곡에서는 마지막 곡으로 wrap)** 의 오디오 · 자켓 · 가사(`lrc`)까지 조용히 미리 받아 둡니다(2곡 큐에서는 같은 곡이라 1회만 · 트랙을 넘길 때마다 새 양옆 곡을 이어서 선로딩). 또한 미디어·가사 fetch 성공 직후에는 메모리 캐시에 즉시 저장하고 반환하며, IndexedDB 저장(`idbPut`)과 150MB LRU 상한 정리(`enforceCap`)는 **백그라운드(fire-and-forget)** 로 실행해 가사 표시와 재생이 저장을 기다리지 않습니다(저장 실패는 조용히 무시 · 기존 오프라인 캐시 동작 100% 유지).

- 📄 **가사 보기 모달 + 모든 곡 스와이프/⋯ 가사 액션(PR #24)** — 플레이리스트의 **모든 곡 행**에서 `←` 왼쪽 스와이프 또는 우측 `⋯` 버튼으로 액션 트레이를 엽니다. 본인 곡·관리자 타인 곡은 4버튼(**`📄 가사`** · `🔒 비공개/🌐 공개` · `✏️ 수정` · `삭제`/`관리자 삭제`, 트레이 260px/288px), 일반·타인·샘플 곡은 **`📄 가사` 1버튼 트레이**(96px)만 노출합니다(기존 비공개/공개·수정·삭제 동작과 `ConfirmDialog` 100% 유지 · 세로 스크롤 방해 없는 `|dx| > |dy|` 축 잠금 유지). **`📄 가사`** 를 누르면 현재 재생 중인 곡을 멈추지 않고 **읽기 전용 가사 모달(`LyricsModal.tsx`)** 이 열려 다른 곡의 가사도 바로 볼 수 있습니다 — 상단에 곡 제목 · 아티스트 · (있으면) `verseRef` 배지 · `×`, 본문은 LRC 타임코드를 제거한 줄바꿈 가사(스크롤 가능), 하단은 **`복사`**(클립보드 + `가사를 복사했어요` 토스트) · `닫기`. `hasLyrics === false` 또는 빈 가사는 `이 노래에는 가사가 없어요.` 안내, 로딩 중 표시와 실패 시 `다시 시도` 버튼을 보여 주며 **실패·빈 가사는 절대 영구 캐시하지 않습니다**. 가사는 기존 IndexedDB `dmp_media_cache_v1` `lrc` 레코드를 100% 재사용해 성공 시에만 저장하고, 한 번 본 가사는 2회차·새로고침·오프라인에서 **네트워크 요청 0건으로 즉시 표시**합니다. 메인 가사 패널(`.lyrics`/`.lyrics-list`)과 모달 본문(`.lyrics-modal-body`)은 `overflow-x: hidden` · `overscroll-behavior-x: none` · `touch-action: pan-y` · 줄 `overflow-wrap: anywhere` 로 모바일 좌우 흔들림·가로 스크롤을 잠급니다 · i18n v14(299키 · ko/en/ja · 신규 10키)

- ✏️ **본인 · 관리자 곡 정보 수정 시트 + revision(PR #23)** — 본인 곡 또는 관리자 타인 곡의 `←` 스와이프 트레이 / `⋯` 메뉴에 **`✏️ 수정`** 이 생겼습니다(타인 곡 비관리자는 여전히 미노출 · sample 곡 제외). 편집 시트(`EditTrackSheet.tsx`)는 지금 값으로 프리필된 **제목(필수 1~120자)** · **아티스트/출처(≤80자)** · **성구 참조**(DBT60 정본 `verse-index.json` 자동완성 + 부드러운 오타 경고) · **팩**(정본 4팩 빠른 칩) · **메모(≤2,000자)** 5필드를 보여 주고, 저장하면 HQ Callable `updateTrackMeta({ trackId, title, artist, verseRef, pack, memo })`(30초 타임아웃)가 권한(작성자 또는 admin) 검증 · `verseKey` 재파생 · `revision` 원자 증가(1→2) · `updatedAt` 갱신을 수행합니다. 성공하면 `remoteTracks` · `offlineTracks` · `saveTracksMetaSnapshot` 에 `revision · verseRef · verseKey · pack · title · artist · memo · updatedAt` 이 **즉시** 반영됩니다(목록 행 · 스냅샷 · 오프라인 저장본). 저장 중에는 버튼·입력이 비활성화(`저장 중…`)되고 완료/실패 토스트가 뜹니다 — 실패(`permission-denied` · `unauthenticated` · `invalid-argument` · `not-found` · `network`) 시 기존 값 유지 + 오류 토스트. 관리자가 타인 곡을 수정하면 시트에 **`ADMIN`** 배지와 안내 문구가 붙습니다 · i18n v13(289키 · ko/en/ja)

- 🔄 **온라인 복귀 자동 재조회 · 삭제 즉시 반영(PR #21)** — 첫 부팅이 타임아웃돼 `오프라인 저장본`으로 떨어져도, 기기가 다시 온라인이 되거나(`online` 이벤트) 앱으로 돌아오면(`visibilitychange` visible) Firestore `tracks` 를 자동으로 다시 조회해 최신 목록으로 바꾸고 **`오프라인 저장본` 배지를 즉시 해제**합니다(진행 중 중복 가드 · 성공 후 12초 throttle). 곡을 삭제하면 Firestore 목록·오프라인 저장본·`localStorage` 스냅샷(`dmp_tracks_meta_v1`)을 **즉시 같은 목록으로** 맞춥니다(마지막 곡을 지워 0곡이 돼도 빈 스냅샷 `[]` 로 저장). 문서가 이미 서버에 없거나(`not-found`) 네트워크가 지연돼도 로컬 정리 후 오류 토스트 없이 깔끔하게 삭제됩니다 · i18n 무변경 v12(271키)

- 🛡️ **관리자 타인 곡 관리(PR #20)** — Firebase ID 토큰 Custom Claim `admin === true` + `email_verified` AND Firestore `user_profile/{uid}.roles` 에 `'admin'` 이 **모두** 있을 때만 `isAdmin = true`(하나라도 없거나 조회 실패 시 기존 화면·동작 100% 동일). 관리자는 타인 Firestore 곡에도 **`←` 스와이프** · **`⋯` 버튼**(44×44)으로 액션 트레이를 열어 **`🔒 비공개` ↔ `🌐 공개`** 전환과 **`🗑 관리자 삭제`** 를 할 수 있습니다(행 높이 66px 유지 · sample 곡 제외). 타인 곡 전환은 클라이언트 `updateDoc` 없이 HQ `updateTrackVisibility({ trackId, visibility })` 만 호출해 서버가 Storage 메타데이터와 `tracks/{trackId}.visibility` 를 원자적으로 갱신합니다(HQ 관리자 확장 배포 후 실동작) · 관리자 삭제는 기존 확인 모달에 **`ADMIN` 경고 배지** 와 `Storage 파일 · 댓글 · 트랙 문서가 영구 삭제` 안내를 보여 주고, 확인 시 HQ `deleteSongAndEtcByAdmin({ trackId })` 로 Storage · 댓글 · 트랙을 완전 삭제한 뒤 카운트 토스트를 띄웁니다 · 본인 곡의 기존 `비공개 전환` + `삭제` 경로는 그대로 · i18n v12(271키 · ko/en/ja)
- 🎼 **메인 재생 버튼 4바 미니 이퀄라이저(PR #19)** — 음악이 재생 중일 때 메인 재생/일시정지 버튼(`play-btn`)의 `⏸` 아이콘 자리에 4개의 둥근 막대(`data-dmp-equalizer="true"` · `data-dmp-eq-bar="0..3"` · 폭 3px · 갭 2.5px · 높이 24px)가 `scaleY(0.3~1)` 로 부드럽게 오르내립니다. 버튼 글자색(`currentColor`)을 그대로 쓰고 순수 CSS 키프레임(`@keyframes dmp-eq-bar` · duration 0.9/1.1/0.8/1.0s · delay 0/-0.25/-0.5/-0.15s · JS rAF 0)이라 라이트/다크 자동 고대비입니다. 정지 상태는 기존 `▶` 그대로 · `prefers-reduced-motion: reduce` 에서는 애니메이션을 멈추고 정적 균형 높이(0.4/0.85/0.55/0.75)로 멈춥니다 · 버튼 크기·그라디언트·`aria-label`·탭 시 일시정지(`currentTime` 위치 유지) 동작 100% 유지 · i18n 무변경(v11 261키)

- 🔎 **정본 성구 `verse-index.json` 자동완성 · 오타 경고(PR #17)** — 《Daily Bible Touch 60》 정본 `https://dailybibletouch60.web.app/data/verse-index.json`(371구절 · 4팩)을 업로드 시트에 연동합니다. 성구 참조 칸에 한글(`고전`, `시 119`) · 영문(`1cor`, `1 Corinthians`) · 키(`1cor-2-12`)를 입력하면 **최대 6건 추천 후보**가 뜨고, 후보를 **탭 한 번**으로 `verseRef` · 표준 키(`verseKey`) · `pack`(정본 `packCode` 예 `tms60-26`)을 채웁니다. 팩 칸에는 정본 팩 빠른 선택 칩 4종(`네비게이토 60구절` · `제자훈련 180구절` · `시편 & 잠언 100선` · `자유 등록 팩`)이 붙습니다. 정본 371구절에 없는 구절(`1Cor99:99`)은 조용한 경고 배지 `정본 인덱스에 없는 구절이에요 (자유 곡은 그대로 올릴 수 있어요)`만 보여 주고 **업로드는 절대 막지 않습니다**. 응답은 `localStorage.dmp_verse_index_v1` 에 `version` 비교로 캐시하며 **404 · 오프라인 · 타임아웃 시 기존 캐시 또는 기존 자유 입력/`verseRefParser` 자동 프리필로 조용히 폴백**합니다 · i18n v11(261키 · ko/en/ja)

- ↔️ **플레이리스트 좌우 스와이프 액션(PR #16)** — 내 곡 행 아래에 세로로 펼쳐져 있던 `🔒 비공개로 바꾸기` · `삭제` 버튼 줄을 없애 리스트가 시원해졌습니다(own · 타인 행 모두 66px · 390×844 시트에 한 화면 6곡+). 내 곡은 **`←` 스와이프**로 행 우측 뒤의 액션 트레이(**`🔒 비공개` ↔ `🌐 공개`** · **`삭제`**)를 열고, **`→` 스와이프** · 다른 행/같은 행 탭 · 목록 바깥 탭으로 닫습니다(동시에 1행만 열림). 세로 스크롤은 방해하지 않습니다(`|dx| > |dy|` 일 때만 가로 스와이프 · `touch-action: pan-y`). 데스크톱·접근성 폴백은 내 곡 우측 **`⋯` 버튼**(44×44 · `aria-expanded` · `aria-controls` · 키보드 Enter). 타인 곡은 트레이를 열지 않습니다. `삭제`는 기존 확인 다이얼로그(`ConfirmDialog`) 절차 그대로 · `prefers-reduced-motion` 즉시 이동 · i18n v10(258키)

- 🏷️ **성구 참조 자동 파싱 + 업로드 폼 프리필(PR #15)** — 업로드할 파일을 고르면 파일명(없으면 제목·아티스트)에서 성구 참조를 조용히 읽어 업로드 시트의 **`성구 참조(선택)` · `팩(선택)`** 에 자동으로 채워 줍니다(직접 수정/삭제 가능 · 고친 값은 자동 프리필이 덮어쓰지 않음) · 입력한 성구 참조가 표준 키로 읽히면 `표준 키: 1cor-2-12` 배지를 보여 줍니다. 저장할 때 선택 필드 `verseKey` · `verseRef` · `pack` · `originalFileName` 을 `tracks/{trackId}` 에 함께 저장합니다(`firestore.rules` 변경 0). **성경 구절이 아닌 파일명(`song.mp3` · `IMG_1234.mp3` · `안쪽의 등불`)은 절대 차단하지 않고 `{ verseKey: null, verseRef: null, pack: null }` 로 조용히 통과합니다.**
  - **파일명 규칙**: `dbt60-{YYYY-MM-DD}-{pack}-{NN}-{verseKey}.{ext}` — 예 `dbt60-2026-12-29-tms60-26-1cor2-12.mp3` → `{ verseKey: '1cor-2-12', verseRef: '1 Corinthians 2:12', pack: 'tms60-26' }` (파일명의 `{pack}-{NN}` 이 Firestore `pack` 값)
  - **자유 성구 표기**: `1Cor2:12` · `1 Corinthians 2:12` · `1John 5:13` · `Revelation 3:20` · `고전 2:12` · `계 3:20` · 복수 절 `1cor 2:12-13` → `1cor-2-12_13`
  - **표준 `verseKey`**: 소문자 영문 약어 + `-` + 장 + `-` + 절 — 예 `1cor-2-12` · `1john-5-13` · `1cor-3-16` · `john-1-12` · `rev-3-20` (복수 절 `1cor-2-12_13`) · 정본 파서 `src/lib/verseRefParser.ts` · 단위 테스트 `npm run test:verse`(33 checks)
  - **기존 공개 6곡 백필**: 2026-12-29 Admin SDK `merge: true` 로 선택 필드만 추가(스킵 0 · 실패 0) + 내부 공급원 버전 `meta/publicTracks` 검증/생성 — 아래 「내부 공급원 버전」 참고

- ✈️ **비행기 모드 오프라인 메타 스냅샷(PR #14)** — Firestore `tracks` 조회가 성공하면 **공개(`visibility === 'public'`) 곡만** 추려 경량 메타(`title · artist · audioSrc · jacketSrc · lrc · isDark · durationSec · authorUid …`)를 `localStorage.dmp_tracks_meta_v1` 에 저장합니다(비공개 곡 0건 · 파싱 실패·용량 초과는 조용히 무시) · 오프라인/타임아웃/실패로 재실행하면 로컬 샘플 대신 마지막 공개 플레이리스트를 복원(`출처 칩: 오프라인 저장본` · i18n v8)하고, IndexedDB `dmp_media_cache_v1` 에 캐시된 곡은 `blob:` URL 로 자켓·가사·재생까지 이어집니다 · 스냅샷도 없을 때만 기존 `SAMPLE_TRACKS` 폴백 · 최신화는 업로드·공개 범위 전환·삭제·메모마다 자동

- 🌗 **곡별 자켓 동적 테마 + Fade-in/Fade-out(PR #12)** — 자켓의 WCAG 상대 휘도를 `64×64` 캔버스로 분석해 `luminance < 0.45 → isDark: true` 로 판정합니다 · 곡 선택(대기) · `play` · `finished(ended)` 때마다 그 곡의 자켓에 맞춰 라이트 ↔ 다크를 부드럽게 자동 전환합니다(`.theme-fade-layer` 배경 그라디언트 크로스페이드 + `0.65s cubic-bezier(0.22,1,0.36,1)` 표면 전환 · `.player-bg-img` 이전 자켓 `is-leaving` fade-out + 새 자켓 `is-entering` fade-in keyframes · `prefers-reduced-motion` 존중) · 헤더 🌙/☀️ 또는 더보기 테마 버튼으로 직접 토글하면 **현재 곡에 한해 수동 값 우선**(자동 전환은 `localStorage` 기본 테마를 덮어쓰지 않음)하고 다음 곡에서 다시 자동 매칭합니다 · 더보기 `자켓 테마 자동 전환` 스위치(기본 ON · `daily-music-player:auto-jacket-theme`)로 OFF 하면 곡이 바뀌어도 테마를 고정합니다 · `track.isDark` 가 없는 기존 트랙은 자켓을 1회 로컬 분석해 폴백하고 실패 시 기존 테마를 유지합니다 · 업로드 시 자켓을 고르면 압축과 함께 분석해 미리보기 표시줄에 `🌙 다크` / `☀️ 라이트` 배지를 보여 주고 `tracks/{id}.isDark`(boolean · 자켓 없으면 생략 · `firestore.rules` 변경 0)로 저장합니다 · i18n v7(248키 × ko/en/ja)

- 🔁 **전체 반복 `blob:` 폴백·복구(PR #11)** — 공개 `http(s)` 트랙(샘플·공개 업로드)은 온라인일 때 **원본 HTTPS 우선** 재생(IndexedDB `blob:` 캐시는 `navigator.onLine === false` 오프라인일 때만 우선 · `prefetchTrackMedia` 오디오·자켓·lrc 3종 캐시는 그대로 유지) · `blob:` 소스 재생 실패(`error` / `play()` 거부) 시 원본 https 주소로 **1회 자동 폴백**(무한 루프 방지 `fallbackTriedRef` · `errorKey` 해제 · 오디오뿐 아니라 `usingVideo` 의 `videoSrc` 도 동일) · 오류 상태에서 ▶를 다시 누르면 `errorKey` 를 지우고 `blob:` 이면 원본 주소로 교체 → `load()` → `play()` 로 자동 복구 · 비공개 트랙(인증 `blob:`)은 기존 그대로

- 📦 **미디어 업로드 5MB 제한(PR #10)** — 음악·영상 파일(MP3 · M4A · MP4 · WebM)은 **최대 5MB** 이하만 올릴 수 있습니다 · 업로드 시트 힌트 `최대 5MB` · 5MB를 넘으면 `uploadErrMediaSize` 안내(5MB 정확히는 통과, 5MB + 1B부터 차단)

- 📝 **가사(lrc) IndexedDB 캐시(PR #9)** — URL 기반 가사(`lrcUrl`)를 IndexedDB `dmp_media_cache_v1`(object store `media` · 같은 DB/버전 유지)에 `kind: 'lrc'` · `text/plain; charset=utf-8` Blob 으로 저장합니다 · 다음 곡 프리페치가 오디오·자켓과 함께 가사도 미리 받아 두고, 2회차·오프라인 로드에서는 **네트워크 재요청 0회로 즉시 가사 표시** · 인라인 `lrc` 텍스트가 있는 곡은 그대로 즉시 표시(중복 저장 안 함) · `blob:` URL 은 캐시하지 않고, 실패 시 빈 가사로 조용히 폴백 · 트랙 삭제/공개 범위 변경 시 `audio · jacket · lrc` 3종 캐시 정리

- 🗜️ **자켓 이미지 WebP 자동 압축(PR #8)** — 자켓을 고르면 브라우저에서 긴 변 1024px 이하로 비율 유지 리사이즈 후 WebP(q=0.82)로 자동 압축해 업로드합니다 · 이미 가벼운 WebP(≤150KB · ≤1024px)는 그대로, WebP 인코딩 미지원·결과가 더 크면 원본 유지 안전 폴백 · 원본 ≤10MB 까지 선택 가능, 최종 업로드 파일은 2MB 이하 검증 · 표시줄에 `이름 · 원본 크기 → 압축 크기`

- 💾 **IndexedDB 미디어 캐시 + iOS 연속 재생(PR #7)** — 오디오·자켓·가사를 IndexedDB `dmp_media_cache_v1`(object store `media` · 최대 150MB · 오래된 순 LRU 삭제)에 저장하고 다음 트랙을 미리 받아 둡니다 · 트랙 전환(`goTo`)·`ended`(한 곡/전체 반복)에서 캐시된 Blob Object URL 로 **같은 `<audio>` 요소를 끊김 없이 동기 전환**해 iOS Safari `NotAllowedError`(재생 차단)를 근본 수정(PR #11 부터 온라인 공개 트랙은 원본 HTTPS 우선 — `blob:` 재생은 오프라인·비공개 트랙에서만) · `<audio>` 는 항상 마운트 유지(`playsInline`) · IndexedDB 불가·CORS·네트워크 오류는 원본 URL 로 조용히 폴백 · 비공개 `blob:` URL 은 캐시하지 않음 · 트랙 삭제/공개 범위 변경 시 캐시 정리

- 🖼️ **자켓 풀블리드 + 투명 유리판(PR #5 · 투명도 PR #6)** — 자켓이 있으면 정사각 액자를 걷어내고 카드 전체를 자켓 이미지(`cover · center`)로 꽉 채웁니다 · 검정 스크림 없이 상단은 자켓이 맑게 보이고, 트랙 정보·시크바·컨트롤은 카드 안쪽 반투명 프로스트 유리판(라이트 `0.42` / 다크 `0.36` · `blur(12px) saturate(135%)`)에 담습니다 · 재생 중 은은한 breathing(`prefers-reduced-motion` 존중) · 자켓이 없거나 트랙에 MP4(`videoSrc`)가 있으면 기존 정사각 자켓 스테이지/영상 영역 그대로(`🎬 영상 보기 ↔ 🖼️ 자켓 보기`, 같은 재생 위치 유지)
- 🎵 **플레이어** — 재생/일시정지(재생 중엔 4바 미니 이퀄라이저 — PR #19) · 이전/다음 · 진행 시크바(현재/전체 시간) · 반복 모드(`반복 끔 → 한 곡 반복 → 전체 반복`) · 재생 속도(`0.8× → 1× → 1.25×`)
- 🎤 **싱크 가사(.lrc / .txt)** — 실시간 하이라이트 · 현재 줄 자동 스크롤 · 가사 줄을 누르면 그 시점으로 점프 · 타임스탬프 없는 일반 텍스트 `.txt` 가사도 싱크 없이 줄 그대로 표시 · 헤더 힌트(`탭해서 이동` / `Tap to jump` / `タップで移動`)는 390px 에서도 항상 1줄
- 📃 **플레이리스트 시트** — 트랙 목록 · 검색 미리보기(제목·가수·앨범) · 재생 중 표시 · 길이
- 📚 **플레이리스트 조회** — 검색(제목 · 가수 · 메모) + 필터 칩 `전체 / 공개 / 내 곡 / 오디오 / 비디오` · 공개 범위 🌐/🔒 칩 · 영상 🎬 칩
- ⬆️ **음악 올리기(`＋ 올리기`)** — 로그인 전용(비로그인 클릭 시 로그인 안내) · 제목 · 아티스트 · 메모 · 공개 범위(기본 🔒 나만보기) · MP3/M4A/MP4/WebM(≤5MB) · 자켓(원본 ≤10MB → WebP 자동 압축 1024px · q=0.82 ≤2MB) · 가사 `.lrc` / `.txt`(≤64KB) · 단계별 진행(미디어/자켓/가사/곡 정보) → Storage 업로드 세션 PUT → Firestore `tracks` 저장 → 목록 즉시 반영 · 자동 선택
- 🔁 **곡 관리 트레이** — 모든 곡 행 `⋯`/`←` 스와이프 → **`📄 가사`**(PR #24 · 읽기 전용 가사 모달) 공통 + 내 곡은 `🔒 비공개` ↔ `🌐 공개` 전환(Storage 메타데이터 + 문서 동기화) · `✏️ 수정`(PR #23 — 곡 정보 수정 시트) · `삭제`(확인 다이얼로그 → 문서 + Storage 미디어 정리) — PR #16 좌우 스와이프 트레이 · 일반·타인·샘플 곡은 `📄 가사` 1버튼 트레이(PR #24) · **관리자(PR #20)** 는 타인 Firestore 곡에도 같은 4버튼 트레이로 `비공개 전환` · `✏️ 수정`(PR #23 · ADMIN 배지) + `관리자 삭제`(ADMIN 경고 모달 → HQ `deleteSongAndEtcByAdmin`)
- 📝 **메모** — 원곡 작성자는 Firestore `tracks/{id}.memo` 저장·수정(≤2,000자) · 샘플 트랙은 기존 로컬 메모 그대로
- 💬 **YouTube형 댓글** — 공개 트랙 최신 20건 + `더 보기` 페이지네이션 · 작성(1~1,000자) · 본인 수정/삭제 · 원곡 작성자 타인 댓글 삭제 · 비공개/샘플 트랙 안내
- 👤 **로그인(Firebase `joshua-24f46`)** — Google 계정 · 이메일/비밀번호(인증 메일) · 비밀번호 재설정 · 로그아웃 · 세션 복원
- 🗂️ **Firestore `tracks` 조회** — 공개 트랙 + 로그인 사용자의 내 곡(비공개 포함) · 규칙 오류/오프라인이면 PR #14 공개 스냅샷(`dmp_tracks_meta_v1`) 복원 → 스냅샷도 없을 때만 로컬 샘플 트랙 폴백
- 👓 **노안 배려 & 감각** — 글자 크기 4단계(기본 +2px) · 손글씨체 6종 + 기본 정자체(손글씨는 앱 전체 Bold 700) · 라이트/다크 · 유리(glass) 카드 · 390×844 모바일 우선 · 가로 넘침 0px
- 🌐 **UI i18n** — `data/daily-music-player_i18n.json` (`ko / en / ja` · PR #24 **v14 299키** · RTDB `/i18n/daily-music-player` 동기화)
- 📲 **PWA** — `public/sw.js`(캐시 이름 빌드 시 `dmp-YYYYMMDD-HHmmss-shortSha` 자동 주입) · manifest · 아이콘(피치 헤드폰 턴테이블 요정 — `apple-touch-icon.png` 180 · `icon-192.png` · `icon-512.png` · `favicon-32.png`)

### 첫 실행 샘플 트랙

**《건너온 아침》 v4** (John 5:24 · 2026-12-27 · 2분 32초) — `public/samples/`
- `audio/john5-24-v4.mp3` · `jackets/john5-24-v4.webp` (1024×1024 · `isDark: false` 실측 휘도 0.7748) · `lyrics/john5-24-v4.lrc` (28줄)

## 시작하기

```bash
npm ci
npm run dev        # http://localhost:5173/DailyMusicPlayer/
npm run typecheck  # tsc --noEmit (src + vite.config.ts)
npm run test:verse # PR #15 성구 참조 파서 단위 테스트(33 checks)
npm run build      # typecheck + vite build → dist/
npm run preview    # dist 미리보기
```

## 배포

- `main` 푸시 → `.github/workflows/deploy-pages.yml` (build → deploy 2-job GitHub Pages Actions)
- `dev` 푸시 / `main` 대상 PR → `.github/workflows/ci-vite.yml` (typecheck + build + dist/SW 검증)
- GitHub Pages Source: **GitHub Actions** 활성화 완료(2026-12-27).

## Firebase 백엔드 문서 약속 (HQ PR #52 규칙 정본)

- `tracks/{trackId}` 필수: `authorUid` · `title`(1~120자) · `visibility`(`public|private`) · `mediaType`(`audio|video`) · `createdAt`(`serverTimestamp()`) / 선택: `memo`(≤2,000자) · `durationSec` · `artist` · `album` · `audioUrl` · `videoUrl` · `jacketUrl` · `lrc` · `lrcUrl` · `storagePaths` · `isDark`(PR #12 · boolean · 기존 3곡 백필 완료) · **`verseKey` · `verseRef` · `pack` · `originalFileName`**(PR #15 · string · 공개 6곡 백필 완료 · `firestore.rules` 변경 0)
- **내부 공급원 버전 `meta/publicTracks` (PR #15)**: DMP 에 추가/변경이 있을 때 버전을 올린다 — `{ version: int ≥ 1, count: 공개 트랙 수, updatedAt: serverTimestamp }`. `firestore.rules` 에 `meta/*` 규칙이 없어 **클라이언트 직접 쓰기는 불가**(규칙 변경 없음). 역할 분담: ① 1회성 점검/백필은 Admin SDK 스크립트가 수행(2026-12-29 기존 공개 6곡 백필에서 없어서 생성 `version: 1` · `count: 6`) ② 앞으로의 자동 bump 은 **HQ 서버 트리거 `onDocumentWritten('tracks/{trackId}')`**(`pickle-prjs-dash-board/functions`)가 곡 쓰기와 원자적으로 `version + 1` · `count` 재계산 · `updatedAt` 갱신 — HQ 후속 작업입니다.
- `tracks/{trackId}/comments/{commentId}` 정확히 5필드: `authorUid` · `author`(1~30자) · `body`(1~1,000자) · `createdAt` · `updatedAt`
- Callable(`asia-northeast3`): `createTrackUploadUrl` · `updateTrackVisibility` · `deleteTrackMedia` (+ 트리거 `onTrackDeleted`) · Storage `music/{uid}/{trackId}/{fileName}`

## 문서

- 정본 지침서: [`AGENTS.md`](./AGENTS.md)
- 라이선스: [MIT](./LICENSE) © 2026 Joshua Park
