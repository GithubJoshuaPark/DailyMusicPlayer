/**
 * UploadSheet — 음악 올리기 시트 (Step 2 · HQ PR #52)
 *
 *  · 로그인(이메일 인증 완료/Google) 사용자 전용 — 비로그인 상태면 로그인 안내를 보여 준다.
 *  · 입력: 제목(필수 1~120자) · 아티스트/출처(선택) · 메모(선택 ≤2,000자) ·
 *          공개 범위(모두보기 public / 나만보기 private · 기본 private) ·
 *          음악/영상 파일(MP3/M4A/MP4/WebM ≤5MB · 필수) · 자켓 이미지(WebP/JPG/PNG · 선택 · 원본 ≤10MB → 클라이언트 WebP 자동 압축 ≤2MB · PR #8) · 가사 .lrc / .txt(≤64KB · 선택)
 *  · 진행: createTrackUploadUrl → PUT (미디어 · 자켓 · 가사) → tracks/{trackId} setDoc → onUploaded(track)
 *  · 자켓 선택 시 `compressJacketImage()` 로 비동기 압축(1024px · q=0.82). 압축 중에는 표시줄에 `원본크기 → 압축 중…`, 완료 후 `이름 · 원본크기 → 압축크기`.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { AuthUser, Track, TrackVisibility, UiLang } from '../types/dmp';
import type { Translate } from '../hooks/useI18n';
import {
  JACKET_INPUT_MAX_BYTES,
  LRC_MAX_BYTES,
  MEDIA_MAX_BYTES,
  TRACK_ARTIST_MAX,
  TRACK_MEMO_MAX,
  TRACK_TITLE_MAX,
  TrackError,
  formatBytes,
  uploadTrack,
  validateJacketFile,
  validateJacketSourceFile,
  validateLrcFile,
  validateMediaFile,
  validateUploadForm,
  type UploadFormValues,
  type UploadStage,
  type UploadStageStatus,
} from '../lib/trackStore';
import { compressJacketImage, compressedInfo, type JacketCompressionInfo } from '../lib/imageCompress';
import { analyzeJacketIsDark, type JacketThemeResult } from '../lib/jacketTheme';
import { parseVerseRef } from '../lib/verseRefParser';
import {
  findVerseInIndex,
  loadVerseIndex,
  readCachedVerseIndex,
  searchVerses,
  verseDisplayReference,
  type VerseIndex,
  type VerseIndexVerse,
} from '../lib/verseIndexClient';
import { BottomSheet } from './BottomSheet';
import { Icon } from './Icons';

interface UploadSheetProps {
  open: boolean;
  onClose: () => void;
  t: Translate;
  lang: UiLang;
  user: AuthUser | null;
  onOpenAuth: () => void;
  onUploaded: (track: Track) => void;
  onToast: (text: string, tone?: 'info' | 'success' | 'warn' | 'error') => void;
}

type ProgressState = Record<UploadStage, UploadStageStatus>;

const IDLE_PROGRESS: ProgressState = { media: 'idle', jacket: 'idle', lrc: 'idle', doc: 'idle' };

const STAGE_ROWS: Array<{ stage: UploadStage; labelKey: string }> = [
  { stage: 'media', labelKey: 'uploadStageMedia' },
  { stage: 'jacket', labelKey: 'uploadStageJacket' },
  { stage: 'lrc', labelKey: 'uploadStageLrc' },
  { stage: 'doc', labelKey: 'uploadStageDoc' },
];

function statusKey(status: UploadStageStatus): string {
  if (status === 'working') return 'uploadStatusWorking';
  if (status === 'done') return 'uploadStatusDone';
  if (status === 'skipped') return 'uploadStatusSkipped';
  if (status === 'failed') return 'uploadStatusFailed';
  return 'uploadStatusIdle';
}

export function UploadSheet({ open, onClose, t, lang, user, onOpenAuth, onUploaded, onToast }: UploadSheetProps) {
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  /* PR #15 — 성구 참조(선택) · 팩(선택): 파일명(없으면 제목·아티스트)에서 자동 프리필 · 사용자가 자유롭게 수정/삭제 가능 */
  const [verseRef, setVerseRef] = useState('');
  const [pack, setPack] = useState('');
  /** PR #17 — 정본 verse-index(자동완성 · 팩 빠른 선택 · 오타 경고). 없으면 null 로 조용히 폴백 */
  const [verseIndex, setVerseIndex] = useState<VerseIndex | null>(null);
  /** PR #17 — 자동완성 후보를 탭해 고른 정본 표준 키(직접 수정하면 해제) */
  const [selectedVerseKey, setSelectedVerseKey] = useState<string | null>(null);
  /** PR #17 — 성구 참조 추천 목록 열림 여부 */
  const [verseSuggestOpen, setVerseSuggestOpen] = useState(false);
  const [memo, setMemo] = useState('');
  const [visibility, setVisibility] = useState<TrackVisibility>('private');
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  /** 사용자가 고른 자켓 원본 (표시용) */
  const [jacketSource, setJacketSource] = useState<File | null>(null);
  /** 실제 업로드할 자켓 — 압축된 WebP (또는 스킵·폴백이면 원본) */
  const [jacketFile, setJacketFile] = useState<File | null>(null);
  const [jacketInfo, setJacketInfo] = useState<JacketCompressionInfo | null>(null);
  const [jacketCompressing, setJacketCompressing] = useState(false);
  /** PR #12 — 자켓 WCAG 상대 휘도 분석 결과(`🌙 다크` / `☀️ 라이트` 배지 · isDark 저장) */
  const [jacketTheme, setJacketTheme] = useState<JacketThemeResult | null>(null);
  const [lrcFile, setLrcFile] = useState<File | null>(null);
  const [errorKey, setErrorKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ProgressState>(IDLE_PROGRESS);

  const mediaRef = useRef<HTMLInputElement | null>(null);
  const jacketRef = useRef<HTMLInputElement | null>(null);
  const lrcRef = useRef<HTMLInputElement | null>(null);
  /** 자켓 압축 작업 번호 — 새 선택 · 시트 닫힘 시 늘려 오래된 비동기 결과를 무시한다 */
  const jacketJobRef = useRef(0);
  /** PR #15 — 사용자가 성구 참조/팩을 직접 고쳤는지(고친 값은 자동 프리필이 덮어쓰지 않는다) */
  const verseEditedRef = useRef(false);
  const packEditedRef = useRef(false);
  /** PR #15 — 자동 프리필 출처 — 파일명에서 찾았으면 제목·아티스트 입력으로 덮어쓰지 않는다 */
  const verseAutoSourceRef = useRef<'file' | 'title' | 'artist' | null>(null);

  /* 열릴 때마다 새 폼 (닫힘 시 진행 중 압축 결과도 무시) */
  useEffect(() => {
    jacketJobRef.current += 1;
    if (!open) {
      setJacketCompressing(false);
      return;
    }
    setTitle('');
    setArtist('');
    setVerseRef('');
    setPack('');
    setSelectedVerseKey(null);
    setVerseSuggestOpen(false);
    verseEditedRef.current = false;
    packEditedRef.current = false;
    verseAutoSourceRef.current = null;
    setMemo('');
    setVisibility('private');
    setMediaFile(null);
    setJacketSource(null);
    setJacketFile(null);
    setJacketInfo(null);
    setJacketCompressing(false);
    setJacketTheme(null);
    setLrcFile(null);
    setErrorKey('');
    setBusy(false);
    setProgress(IDLE_PROGRESS);
    if (mediaRef.current) mediaRef.current.value = '';
    if (jacketRef.current) jacketRef.current.value = '';
    if (lrcRef.current) lrcRef.current.value = '';
  }, [open]);

  /* PR #17 — 시트가 열리면 정본 verse-index 로드. 캐시가 있으면 즉시 보여 주고, 404/오프라인/실패는 조용히 null 폴백 */
  useEffect(() => {
    if (!open || !user) return;
    let alive = true;
    const cached = readCachedVerseIndex();
    if (cached) setVerseIndex(cached);
    void loadVerseIndex().then((idx) => {
      if (alive && idx) setVerseIndex(idx);
    });
    return () => {
      alive = false;
    };
  }, [open, user]);

  const handleClose = (): void => {
    if (busy) return;
    onClose();
  };

  /**
   * PR #15 — 문자열(파일명 · 제목 · 아티스트)에서 성구 참조·팩을 자동으로 채운다.
   *  · parseVerseRef 는 성경 구절이 아니면 `{ verseKey: null, verseRef: null, pack: null }` 을 조용히 돌려준다(차단 없음).
   *  · force=true — 새 파일을 고를 때 (같은 파일명 파싱을 기준으로 다시 채운다)
   */
  const applyVerseParse = (text: string, source: 'file' | 'title' | 'artist', force = false): boolean => {
    const parsed = parseVerseRef(text);
    if (!parsed.verseKey && !parsed.pack) return false;
    let applied = false;
    if (parsed.verseRef && parsed.verseKey && (force || !verseEditedRef.current)) {
      if (source === 'file' || force || verseAutoSourceRef.current !== 'file') {
        setVerseRef(parsed.verseRef);
        setSelectedVerseKey(null);
        verseAutoSourceRef.current = source;
        applied = true;
      }
    }
    if (parsed.pack && (force || !packEditedRef.current)) {
      setPack(parsed.pack);
      applied = true;
    }
    return applied;
  };

  const pickMedia = (file: File | null): void => {
    setMediaFile(file);
    const err = validateMediaFile(file);
    setErrorKey(err ?? '');
    if (!file) return;
    /* PR #15 — 파일 선택 시 파일명 → (없으면) 제목 → 아티스트 순으로 성구 참조·팩 자동 프리필 */
    verseEditedRef.current = false;
    packEditedRef.current = false;
    verseAutoSourceRef.current = null;
    setVerseSuggestOpen(false);
    const fromFile = applyVerseParse(file.name, 'file', true);
    if (!fromFile) {
      const fromTitle = applyVerseParse(title, 'title', true);
      if (!fromTitle) applyVerseParse(artist, 'artist', true);
    }
  };

  const pickJacket = (file: File | null): void => {
    jacketJobRef.current += 1;
    const job = jacketJobRef.current;
    setJacketSource(file);
    setJacketInfo(null);
    setJacketCompressing(false);
    setJacketTheme(null);
    if (!file) {
      setJacketFile(null);
      setErrorKey('');
      return;
    }
    const srcErr = validateJacketSourceFile(file);
    if (srcErr) {
      /* 원본 선택 단계에서 거절 — validateUploadForm 도 같은 파일로 막히도록 jacketFile 에 둔다 */
      setJacketFile(file);
      setErrorKey(srcErr);
      return;
    }
    setJacketFile(null);
    setErrorKey('');
    setJacketCompressing(true);
    /* PR #12 — WebP 압축과 함께 자켓 밝기(isDark) 분석을 병렬 실행(실패 시 null → 배지 없음 · 기존 테마 유지) */
    void analyzeJacketIsDark(file).then((res) => {
      if (jacketJobRef.current !== job) return;
      setJacketTheme(res);
    });
    void compressJacketImage(file).then(
      (out) => {
        if (jacketJobRef.current !== job) return;
        setJacketCompressing(false);
        setJacketFile(out);
        setJacketInfo(compressedInfo(file, out));
        const outErr = validateJacketFile(out);
        if (outErr) setErrorKey(outErr);
      },
      () => {
        if (jacketJobRef.current !== job) return;
        /* 압축 실패 → 원본 유지 (2MB 이하면 그대로 업로드 가능) */
        setJacketCompressing(false);
        setJacketFile(file);
        setJacketInfo(compressedInfo(file, file));
        const outErr = validateJacketFile(file);
        if (outErr) setErrorKey(outErr);
      }
    );
  };

  const pickLrc = (file: File | null): void => {
    setLrcFile(file);
    const err = validateLrcFile(file);
    setErrorKey(err ?? '');
  };

  const handleSubmit = async (): Promise<void> => {
    if (busy || jacketCompressing) return;
    if (!user) {
      setErrorKey('uploadErrLoginRequired');
      return;
    }
    const values: UploadFormValues = { title, artist, memo, visibility, mediaFile, jacketFile, lrcFile, verseRef, verseKey: selectedVerseKey ?? undefined, pack, originalFileName: mediaFile ? mediaFile.name : '' };
    const jacketIsDark = typeof jacketTheme?.isDark === 'boolean' ? jacketTheme.isDark : undefined;
    /* 원본 자켓이 선택 단계에서 거절된 경우(타입 · 10MB 초과) 그 오류를 먼저 보여 준다 — 아니면 압축 결과(≤2MB)를 검증 */
    const invalid = (jacketSource ? validateJacketSourceFile(jacketSource) : null) ?? validateUploadForm(values);
    if (invalid) {
      setErrorKey(invalid);
      onToast(t(invalid), 'error');
      return;
    }
    setErrorKey('');
    setBusy(true);
    setProgress(IDLE_PROGRESS);
    try {
      const res = await uploadTrack({
        ...values,
        user,
        jacketIsDark,
        onProgress: (stage, status) => {
          setProgress((prev) => ({ ...prev, [stage]: status }));
        },
      });
      setBusy(false);
      onToast(t('uploadedToast'), 'success');
      onUploaded(res.track);
    } catch (e) {
      const key = e instanceof TrackError ? e.i18nKey : 'uploadErrGeneric';
      setErrorKey(key);
      onToast(t(key), 'error');
      setBusy(false);
    }
  };

  const titleLen = title.trim().length;
  const memoLen = memo.length;
  /* PR #15 — 입력한 성구 참조가 표준 키로 읽히면 미리보기(`표준 키: 1cor-2-12`) · PR #17 자동완성 선택 시 정본 키 우선 */
  const verseKeyPreview = selectedVerseKey ?? (verseRef.trim() ? parseVerseRef(verseRef).verseKey : null);
  /* PR #17 — 정본 인덱스가 로드돼 있을 때만 추천 목록 · 오타 경고(차단 없음) */
  const verseSuggestions = useMemo(() => {
    if (!verseIndex || !verseSuggestOpen) return [];
    const q = verseRef.trim();
    if (!q) return [];
    return searchVerses(verseIndex, q, 6);
  }, [verseIndex, verseRef, verseSuggestOpen]);
  const verseWarning = Boolean(
    verseIndex && verseRef.trim() && !findVerseInIndex(verseIndex, { verseRef, verseKey: selectedVerseKey })
  );

  /** PR #17 — 추천 후보 탭: verseRef · 표준 키(verseKey) · packCode 한 번에 입력 */
  const selectVerseSuggestion = (verse: VerseIndexVerse): void => {
    verseEditedRef.current = true;
    packEditedRef.current = true;
    setVerseRef(verseDisplayReference(verse, lang));
    setSelectedVerseKey(verse.verseKey);
    if (verse.packCode) setPack(verse.packCode);
    setVerseSuggestOpen(false);
    setErrorKey('');
    verseAutoSourceRef.current = null;
  };

  /* 자켓 표시줄 — `이름 · 원본 크기 → 압축 크기` (압축 중에는 `→ 압축 중…`) */
  const jacketEmpty = !jacketSource && !jacketFile;
  let jacketNameText: string;
  if (jacketCompressing && jacketSource) {
    jacketNameText = `${jacketSource.name} · ${formatBytes(jacketSource.size)} → ${t('uploadJacketCompressing')}`;
  } else if (jacketInfo) {
    jacketNameText = jacketInfo.changed
      ? `${jacketInfo.originalName} · ${formatBytes(jacketInfo.originalSize)} → ${formatBytes(jacketInfo.outputSize)}`
      : `${jacketInfo.originalName} · ${formatBytes(jacketInfo.originalSize)}`;
  } else if (jacketSource) {
    jacketNameText = `${jacketSource.name} · ${formatBytes(jacketSource.size)}`;
  } else {
    jacketNameText = t('uploadNoFile');
  }
  const jacketOutputName = jacketInfo ? jacketInfo.outputName : jacketFile ? jacketFile.name : '';
  const jacketOutputBytes = jacketInfo ? jacketInfo.outputSize : jacketFile ? jacketFile.size : '';

  return (
    <BottomSheet open={open} onClose={handleClose} testId="upload-sheet">
      <div className="sheet-tabs-row">
        <h2 className="sheet-title" data-testid="upload-title-heading">
          {t('uploadTitle')}
        </h2>
        <button type="button" className="icon-btn subtle" data-testid="upload-close" aria-label={t('sheetClose')} disabled={busy} onClick={handleClose}>
          <Icon name="close" size={18} />
        </button>
      </div>

      {!user ? (
        <div className="upload-login" data-testid="upload-login-prompt">
          <p className="upload-login-title">{t('uploadLoginTitle')}</p>
          <p className="upload-login-desc">{t('uploadLoginDesc')}</p>
          <button
            type="button"
            className="auth-btn primary"
            data-testid="upload-login-btn"
            onClick={() => {
              onOpenAuth();
            }}
          >
            <Icon name="user" size={17} />
            <span>{t('uploadLoginBtn')}</span>
          </button>
        </div>
      ) : (
        <div className="upload-body" aria-busy={busy || jacketCompressing}>
          <p className="upload-sub">{t('uploadSubtitle')}</p>

          <div className="upload-field">
            <label className="upload-label" htmlFor="upload-title-input">
              {t('uploadFieldTitle')}
              <span className="upload-counter" data-fs-lock data-limit={titleLen > TRACK_TITLE_MAX ? 'true' : 'false'}>
                {titleLen}/{TRACK_TITLE_MAX}
              </span>
            </label>
            <input
              id="upload-title-input"
              className="auth-input upload-input"
              data-testid="upload-title"
              type="text"
              value={title}
              placeholder={t('uploadTitlePlaceholder')}
              autoComplete="off"
              disabled={busy}
              aria-invalid={titleLen > TRACK_TITLE_MAX}
              onChange={(e) => {
                const v = e.target.value;
                setTitle(v);
                setErrorKey('');
                applyVerseParse(v, 'title');
              }}
            />
          </div>

          <div className="upload-field">
            <label className="upload-label" htmlFor="upload-artist-input">
              {t('uploadFieldArtist')}
            </label>
            <input
              id="upload-artist-input"
              className="auth-input upload-input"
              data-testid="upload-artist"
              type="text"
              value={artist}
              placeholder={t('uploadArtistPlaceholder')}
              autoComplete="off"
              disabled={busy}
              aria-invalid={artist.trim().length > TRACK_ARTIST_MAX}
              onChange={(e) => {
                const v = e.target.value;
                setArtist(v);
                setErrorKey('');
                applyVerseParse(v, 'artist');
              }}
            />
          </div>

          {/* PR #15 — 성구 참조(선택) · 팩(선택): 파일명(dbt60-…)이나 제목에서 자동 프리필 · 직접 수정/삭제 가능 */}
          {/* PR #17 — 정본 verse-index 자동완성(최대 6건) · 부드러운 오타 경고(업로드 차단 없음) */}
          <div
            className="upload-field"
            onBlur={(e) => {
              const next = e.relatedTarget as Node | null;
              if (!e.currentTarget.contains(next)) setVerseSuggestOpen(false);
            }}
          >
            <label className="upload-label" htmlFor="upload-verse-ref-input">
              {t('uploadFieldVerseRef')}
            </label>
            <input
              id="upload-verse-ref-input"
              className="auth-input upload-input"
              data-testid="upload-verse-ref"
              type="text"
              value={verseRef}
              placeholder={t('uploadVerseRefPlaceholder')}
              autoComplete="off"
              maxLength={80}
              disabled={busy}
              aria-autocomplete="list"
              aria-controls="upload-verse-suggestions"
              aria-expanded={verseSuggestions.length > 0}
              onFocus={() => {
                if (verseIndex && verseRef.trim()) setVerseSuggestOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setVerseSuggestOpen(false);
              }}
              onChange={(e) => {
                const v = e.target.value;
                verseEditedRef.current = true;
                setSelectedVerseKey(null);
                setVerseRef(v);
                setVerseSuggestOpen(Boolean(v.trim()));
                setErrorKey('');
              }}
            />
            {verseSuggestions.length > 0 && (
              <ul
                className="upload-verse-suggestions"
                id="upload-verse-suggestions"
                data-testid="upload-verse-suggestions"
                role="listbox"
                aria-label={t('uploadVerseSuggestAria')}
              >
                {verseSuggestions.map((v, i) => (
                  <li key={`${v.id}-${i}`} role="presentation">
                    <button
                      type="button"
                      role="option"
                      aria-selected={false}
                      className="upload-verse-suggestion"
                      data-testid={`upload-verse-suggestion-${i}`}
                      data-verse-key={v.verseKey}
                      data-pack-code={v.packCode}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => selectVerseSuggestion(v)}
                    >
                      <span className="upload-verse-suggestion-main">{v.reference}</span>
                      <span className="upload-verse-suggestion-sub">{v.englishReference}</span>
                      <span className="upload-verse-suggestion-meta">
                        {v.verseKey}
                        {v.packCode ? ` · ${v.packCode}` : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <span className="upload-hint" data-testid="upload-verse-ref-hint">
              {t('uploadVerseRefHint')}
            </span>
            {verseKeyPreview && (
              <span className="upload-verse-key" data-testid="upload-verse-key" data-key={verseKeyPreview}>
                {t('uploadVerseKeyLabel', { key: verseKeyPreview })}
              </span>
            )}
            {verseWarning && (
              <span className="upload-verse-warning" role="status" data-testid="upload-verse-warning">
                {t('uploadVerseNotInIndex')}
              </span>
            )}
          </div>

          <div className="upload-field">
            <label className="upload-label" htmlFor="upload-pack-input">
              {t('uploadFieldPack')}
            </label>
            <input
              id="upload-pack-input"
              className="auth-input upload-input"
              data-testid="upload-pack"
              type="text"
              value={pack}
              placeholder={t('uploadPackPlaceholder')}
              autoComplete="off"
              list={verseIndex && verseIndex.packs.length ? 'upload-pack-datalist' : undefined}
              maxLength={40}
              disabled={busy}
              onChange={(e) => {
                packEditedRef.current = true;
                setPack(e.target.value);
                setErrorKey('');
              }}
            />
            {verseIndex && verseIndex.packs.length > 0 && (
              <datalist id="upload-pack-datalist">
                {verseIndex.packs.map((p) => (
                  <option key={p.id} value={p.compactId} label={p.title} />
                ))}
              </datalist>
            )}
            {verseIndex && verseIndex.packs.length > 0 && (
              <div
                className="upload-pack-chips"
                data-testid="upload-pack-chips"
                role="group"
                aria-label={t('uploadPackQuickLabel')}
              >
                {verseIndex.packs.map((p) => {
                  const active = pack === p.compactId || (Boolean(p.compactId) && pack.startsWith(`${p.compactId}-`));
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className={`upload-pack-chip${active ? ' is-active' : ''}`}
                      data-testid={`upload-pack-chip-${p.compactId}`}
                      data-pack={p.compactId}
                      aria-pressed={active}
                      disabled={busy}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        packEditedRef.current = true;
                        setPack(p.compactId);
                        setErrorKey('');
                      }}
                    >
                      <span className="upload-pack-chip-title">{p.title}</span>
                      <span className="upload-pack-chip-count">{p.count}</span>
                    </button>
                  );
                })}
              </div>
            )}
            <span className="upload-hint" data-testid="upload-pack-hint">
              {t('uploadPackHint')}
            </span>
          </div>

          <div className="upload-field">
            <label className="upload-label" htmlFor="upload-memo-input">
              {t('uploadFieldMemo')}
              <span className="upload-counter" data-fs-lock data-limit={memoLen > TRACK_MEMO_MAX ? 'true' : 'false'}>
                {memoLen}/{TRACK_MEMO_MAX}
              </span>
            </label>
            <textarea
              id="upload-memo-input"
              className="memo-input upload-textarea"
              data-testid="upload-memo"
              value={memo}
              rows={3}
              placeholder={t('uploadMemoPlaceholder')}
              disabled={busy}
              aria-invalid={memoLen > TRACK_MEMO_MAX}
              onChange={(e) => {
                setMemo(e.target.value);
                setErrorKey('');
              }}
            />
          </div>

          <div className="upload-field">
            <span className="upload-label" id="upload-vis-label">
              {t('uploadFieldVisibility')}
            </span>
            <div className="vis-picker" role="group" aria-labelledby="upload-vis-label">
              <button
                type="button"
                className={`vis-option${visibility === 'private' ? ' active' : ''}`}
                data-testid="upload-vis-private"
                data-vis="private"
                aria-pressed={visibility === 'private'}
                disabled={busy}
                onClick={() => setVisibility('private')}
              >
                <span className="vis-option-title">{t('visibilityPrivate')}</span>
                <span className="vis-option-desc">{t('uploadVisPrivateDesc')}</span>
              </button>
              <button
                type="button"
                className={`vis-option${visibility === 'public' ? ' active' : ''}`}
                data-testid="upload-vis-public"
                data-vis="public"
                aria-pressed={visibility === 'public'}
                disabled={busy}
                onClick={() => setVisibility('public')}
              >
                <span className="vis-option-title">{t('visibilityPublic')}</span>
                <span className="vis-option-desc">{t('uploadVisPublicDesc')}</span>
              </button>
            </div>
          </div>

          <div className="upload-field">
            <label className="upload-label" htmlFor="upload-media-input">
              {t('uploadFieldMedia')}
            </label>
            <div className="upload-file-row">
              <label className="upload-file-btn" htmlFor="upload-media-input">
                {t('uploadChooseFile')}
              </label>
              <input
                ref={mediaRef}
                id="upload-media-input"
                className="upload-file-native"
                data-testid="upload-media-input"
                type="file"
                accept=".mp3,.m4a,.mp4,.webm,audio/mpeg,audio/mp4,video/mp4,video/webm"
                disabled={busy}
                onChange={(e) => pickMedia(e.target.files && e.target.files[0] ? e.target.files[0] : null)}
              />
              <span className="upload-file-name" data-testid="upload-media-name" data-empty={mediaFile ? 'false' : 'true'}>
                {mediaFile ? `${mediaFile.name} · ${formatBytes(mediaFile.size)}` : t('uploadNoFile')}
              </span>
            </div>
            <span className="upload-hint">{t('uploadMediaHint', { mb: Math.round(MEDIA_MAX_BYTES / (1024 * 1024)) })}</span>
          </div>

          <div className="upload-field">
            <label className="upload-label" htmlFor="upload-jacket-input">
              {t('uploadFieldJacket')}
            </label>
            <div className="upload-file-row">
              <label className="upload-file-btn" htmlFor="upload-jacket-input">
                {t('uploadChooseFile')}
              </label>
              <input
                ref={jacketRef}
                id="upload-jacket-input"
                className="upload-file-native"
                data-testid="upload-jacket-input"
                type="file"
                accept=".webp,.jpg,.jpeg,.png,image/webp,image/jpeg,image/png"
                disabled={busy}
                onChange={(e) => pickJacket(e.target.files && e.target.files[0] ? e.target.files[0] : null)}
              />
              <span
                className="upload-file-name"
                data-testid="upload-jacket-name"
                data-empty={jacketEmpty ? 'true' : 'false'}
                data-compressing={jacketCompressing ? 'true' : 'false'}
                data-compressed={jacketInfo && jacketInfo.changed ? 'true' : 'false'}
                data-original-name={jacketSource ? jacketSource.name : ''}
                data-original-bytes={jacketSource ? jacketSource.size : ''}
                data-output-name={jacketOutputName}
                data-output-bytes={jacketOutputBytes}
                title={jacketInfo && jacketInfo.changed ? `${jacketInfo.originalName} → ${jacketInfo.outputName}` : undefined}
              >
                {jacketNameText}
              </span>
              {jacketTheme && (
                <span
                  className="jacket-theme-badge"
                  data-testid="upload-jacket-theme-badge"
                  data-theme-kind={jacketTheme.isDark ? 'dark' : 'light'}
                  data-luminance={jacketTheme.luminance.toFixed(4)}
                >
                  {t(jacketTheme.isDark ? 'jacketThemeDark' : 'jacketThemeLight')}
                </span>
              )}
            </div>
            <span className="upload-hint" data-testid="upload-jacket-hint">
              {t('uploadJacketHint', { mb: Math.round(JACKET_INPUT_MAX_BYTES / (1024 * 1024)) })}
            </span>
          </div>

          <div className="upload-field">
            <label className="upload-label" htmlFor="upload-lrc-input" data-testid="upload-lrc-label">
              {t('uploadFieldLrc')}
            </label>
            <div className="upload-file-row">
              <label className="upload-file-btn" htmlFor="upload-lrc-input">
                {t('uploadChooseFile')}
              </label>
              <input
                ref={lrcRef}
                id="upload-lrc-input"
                className="upload-file-native"
                data-testid="upload-lrc-input"
                type="file"
                accept=".lrc,.txt,text/plain"
                disabled={busy}
                onChange={(e) => pickLrc(e.target.files && e.target.files[0] ? e.target.files[0] : null)}
              />
              <span className="upload-file-name" data-testid="upload-lrc-name" data-empty={lrcFile ? 'false' : 'true'}>
                {lrcFile ? `${lrcFile.name} · ${formatBytes(lrcFile.size)}` : t('uploadNoFile')}
              </span>
            </div>
            <span className="upload-hint" data-testid="upload-lrc-hint">{t('uploadLrcHint', { kb: Math.round(LRC_MAX_BYTES / 1024) })}</span>
          </div>

          {(busy || progress.media !== 'idle') && (
            <ul className="upload-progress" data-testid="upload-progress" aria-live="polite">
              {STAGE_ROWS.map(({ stage, labelKey }) => {
                const status = progress[stage];
                return (
                  <li key={stage} className="upload-progress-row" data-testid={`upload-progress-${stage}`} data-state={status}>
                    <span className="upload-progress-label">{t(labelKey)}</span>
                    <span className="upload-progress-status">{t(statusKey(status))}</span>
                  </li>
                );
              })}
            </ul>
          )}

          {errorKey && (
            <p className="upload-error" role="alert" data-testid="upload-error" data-key={errorKey}>
              {t(errorKey)}
            </p>
          )}

          <button type="button" className="auth-btn primary upload-submit" data-testid="upload-submit" disabled={busy || jacketCompressing} onClick={() => void handleSubmit()}>
            {busy ? t('uploadSubmitting') : jacketCompressing ? t('uploadJacketCompressing') : t('uploadSubmit')}
          </button>
        </div>
      )}
    </BottomSheet>
  );
}

export default UploadSheet;
