/**
 * UploadSheet — 음악 올리기 시트 (Step 2 · HQ PR #52)
 *
 *  · 로그인(이메일 인증 완료/Google) 사용자 전용 — 비로그인 상태면 로그인 안내를 보여 준다.
 *  · 입력: 제목(필수 1~120자) · 아티스트/출처(선택) · 메모(선택 ≤2,000자) ·
 *          공개 범위(모두보기 public / 나만보기 private · 기본 private) ·
 *          음악/영상 파일(MP3/M4A/MP4/WebM ≤20MB · 필수) · 자켓 이미지(WebP/JPG/PNG ≤2MB · 선택) · 가사 .lrc / .txt(≤64KB · 선택)
 *  · 진행: createTrackUploadUrl → PUT (미디어 · 자켓 · 가사) → tracks/{trackId} setDoc → onUploaded(track)
 */

import { useEffect, useRef, useState } from 'react';
import type { AuthUser, Track, TrackVisibility } from '../types/dmp';
import type { Translate } from '../hooks/useI18n';
import {
  JACKET_MAX_BYTES,
  LRC_MAX_BYTES,
  MEDIA_MAX_BYTES,
  TRACK_ARTIST_MAX,
  TRACK_MEMO_MAX,
  TRACK_TITLE_MAX,
  TrackError,
  formatBytes,
  uploadTrack,
  validateJacketFile,
  validateLrcFile,
  validateMediaFile,
  validateUploadForm,
  type UploadFormValues,
  type UploadStage,
  type UploadStageStatus,
} from '../lib/trackStore';
import { BottomSheet } from './BottomSheet';
import { Icon } from './Icons';

interface UploadSheetProps {
  open: boolean;
  onClose: () => void;
  t: Translate;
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

export function UploadSheet({ open, onClose, t, user, onOpenAuth, onUploaded, onToast }: UploadSheetProps) {
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [memo, setMemo] = useState('');
  const [visibility, setVisibility] = useState<TrackVisibility>('private');
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [jacketFile, setJacketFile] = useState<File | null>(null);
  const [lrcFile, setLrcFile] = useState<File | null>(null);
  const [errorKey, setErrorKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ProgressState>(IDLE_PROGRESS);

  const mediaRef = useRef<HTMLInputElement | null>(null);
  const jacketRef = useRef<HTMLInputElement | null>(null);
  const lrcRef = useRef<HTMLInputElement | null>(null);

  /* 열릴 때마다 새 폼 */
  useEffect(() => {
    if (!open) return;
    setTitle('');
    setArtist('');
    setMemo('');
    setVisibility('private');
    setMediaFile(null);
    setJacketFile(null);
    setLrcFile(null);
    setErrorKey('');
    setBusy(false);
    setProgress(IDLE_PROGRESS);
    if (mediaRef.current) mediaRef.current.value = '';
    if (jacketRef.current) jacketRef.current.value = '';
    if (lrcRef.current) lrcRef.current.value = '';
  }, [open]);

  const handleClose = (): void => {
    if (busy) return;
    onClose();
  };

  const pickMedia = (file: File | null): void => {
    setMediaFile(file);
    const err = validateMediaFile(file);
    setErrorKey(err ?? '');
  };

  const pickJacket = (file: File | null): void => {
    setJacketFile(file);
    const err = validateJacketFile(file);
    setErrorKey(err ?? '');
  };

  const pickLrc = (file: File | null): void => {
    setLrcFile(file);
    const err = validateLrcFile(file);
    setErrorKey(err ?? '');
  };

  const handleSubmit = async (): Promise<void> => {
    if (busy) return;
    if (!user) {
      setErrorKey('uploadErrLoginRequired');
      return;
    }
    const values: UploadFormValues = { title, artist, memo, visibility, mediaFile, jacketFile, lrcFile };
    const invalid = validateUploadForm(values);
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
        <div className="upload-body" aria-busy={busy}>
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
                setTitle(e.target.value);
                setErrorKey('');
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
                setArtist(e.target.value);
                setErrorKey('');
              }}
            />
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
              <span className="upload-file-name" data-testid="upload-jacket-name" data-empty={jacketFile ? 'false' : 'true'}>
                {jacketFile ? `${jacketFile.name} · ${formatBytes(jacketFile.size)}` : t('uploadNoFile')}
              </span>
            </div>
            <span className="upload-hint">{t('uploadJacketHint', { mb: Math.round(JACKET_MAX_BYTES / (1024 * 1024)) })}</span>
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

          <button type="button" className="auth-btn primary upload-submit" data-testid="upload-submit" disabled={busy} onClick={() => void handleSubmit()}>
            {busy ? t('uploadSubmitting') : t('uploadSubmit')}
          </button>
        </div>
      )}
    </BottomSheet>
  );
}

export default UploadSheet;
