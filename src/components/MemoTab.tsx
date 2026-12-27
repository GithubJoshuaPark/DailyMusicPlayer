import { useEffect, useState } from 'react';
import type { AuthUser, Memo, Track } from '../types/dmp';
import type { Translate } from '../hooks/useI18n';
import type { ToastTone } from './Toast';
import { MEMO_MAX_LENGTH } from '../hooks/useMemos';
import { TRACK_MEMO_MAX } from '../lib/trackStore';
import { Icon } from './Icons';
import { TrackComments } from './TrackComments';

interface MemoTabProps {
  t: Translate;
  track: Track | null;
  user: AuthUser | null;
  memos: Memo[];
  onAdd: (text: string) => boolean;
  onRemove: (id: string) => void;
  onToast: (text: string, tone?: ToastTone) => void;
  onOpenAuth: () => void;
  /** 원곡 작성자 메모 저장 — tracks/{trackId}.memo (≤2,000자) */
  onSaveTrackMemo: (track: Track, memo: string) => Promise<boolean>;
}

function formatStamp(ms: number): string {
  try {
    const d = new Date(ms);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${mm}-${dd} ${hh}:${mi}`;
  } catch {
    return '';
  }
}

/**
 * 메모 · 댓글 탭 (Step 2)
 *  · 샘플 트랙: 기존 localStorage `dmp_memos_v1` 미리보기 메모 그대로 + 댓글은 안내 카드
 *  · Firestore 트랙: 원곡 작성자는 `tracks/{id}.memo` 편집(≤2,000자) · 다른 사람은 읽기 전용
 *  · 공개 Firestore 트랙: YouTube 형 댓글(최신 20건 · 더 보기 · 수정/삭제)
 *  · 비공개 트랙: 댓글 불가 안내
 */
export function MemoTab({ t, track, user, memos, onAdd, onRemove, onToast, onOpenAuth, onSaveTrackMemo }: MemoTabProps) {
  const [text, setText] = useState('');
  const [memoDraft, setMemoDraft] = useState('');
  const [memoError, setMemoError] = useState('');
  const [memoBusy, setMemoBusy] = useState(false);

  const isFirestore = track?.source === 'firestore';
  const isOwner = !!track && isFirestore && !!user && track.authorUid === user.uid;

  /* 트랙을 바꾸면 작성자 메모 초안을 그 트랙의 memo 로 맞춘다 */
  useEffect(() => {
    setMemoDraft(track?.source === 'firestore' ? track.memo ?? '' : '');
    setMemoError('');
    setMemoBusy(false);
  }, [track?.id, track?.source, track?.memo]);

  const trimmed = text.trim();
  const tooLong = text.length > MEMO_MAX_LENGTH;
  const canSave = !!track && trimmed.length > 0 && !tooLong;

  const handleSaveLocal = (): void => {
    if (tooLong) {
      onToast(t('memoTooLong'), 'error');
      return;
    }
    if (!canSave) return;
    const ok = onAdd(text);
    if (ok) {
      setText('');
      onToast(t('memoSavedToast'), 'success');
    }
  };

  const memoDraftTooLong = memoDraft.trim().length > TRACK_MEMO_MAX;
  const memoDirty = !!track && isFirestore && memoDraft.trim() !== (track.memo ?? '');

  const handleSaveTrackMemo = async (): Promise<void> => {
    if (!track || !isOwner || memoBusy) return;
    if (memoDraftTooLong) {
      setMemoError(t('trackMemoTooLong'));
      onToast(t('trackMemoTooLong'), 'error');
      return;
    }
    setMemoError('');
    setMemoBusy(true);
    const ok = await onSaveTrackMemo(track, memoDraft);
    setMemoBusy(false);
    if (!ok) setMemoError(t('trackMemoSaveError'));
  };

  return (
    <div className="tab-body" data-testid="memo-tab">
      {track && isFirestore ? (
        <div className="track-memo-card" data-testid="track-memo-card" data-owner={isOwner ? 'true' : 'false'}>
          <div className="memo-section-head">
            <span className="memo-section-title">
              <Icon name="memo" size={15} /> {t('trackMemoTitle')}
            </span>
            {isOwner ? <span className="memo-local-badge">{t('trackMemoOwnerBadge')}</span> : null}
          </div>
          {isOwner ? (
            <div className="memo-form">
              <textarea
                className="memo-input"
                data-testid="track-memo-input"
                value={memoDraft}
                onChange={(e) => {
                  setMemoDraft(e.target.value);
                  setMemoError('');
                }}
                placeholder={t('trackMemoPlaceholder')}
                rows={3}
                aria-label={t('trackMemoTitle')}
                aria-invalid={memoDraftTooLong}
              />
              <div className="memo-form-foot">
                <span className={`memo-count${memoDraftTooLong ? ' is-limit' : ''}`} data-fs-lock data-testid="track-memo-count">
                  {memoDraft.trim().length}/{TRACK_MEMO_MAX}
                </span>
                <button
                  type="button"
                  className="memo-save-btn"
                  data-testid="track-memo-save"
                  disabled={memoBusy || !memoDirty}
                  onClick={() => void handleSaveTrackMemo()}
                >
                  {memoBusy ? t('trackMemoSaving') : t('trackMemoSave')}
                </button>
              </div>
              {memoError && (
                <p className="upload-error" role="alert" data-testid="track-memo-error">
                  {memoError}
                </p>
              )}
            </div>
          ) : track.memo ? (
            <p className="memo-text" data-testid="track-memo-readonly">
              {track.memo}
            </p>
          ) : (
            <p className="tab-empty track-memo-empty" data-testid="track-memo-readonly-empty">
              {t('trackMemoEmpty')}
            </p>
          )}
        </div>
      ) : (
        <>
          <p className="sample-memo-note" data-testid="sample-memo-note">
            {t('sampleMemoNote')}
          </p>

          <div className="memo-form">
            <textarea
              className="memo-input"
              data-testid="memo-input"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t('memoPlaceholder')}
              rows={3}
              maxLength={MEMO_MAX_LENGTH + 50}
              aria-label={t('memoPlaceholder')}
            />
            <div className="memo-form-foot">
              <span className={`memo-count${text.length >= MEMO_MAX_LENGTH ? ' is-limit' : ''}`} data-fs-lock>
                {text.length}/{MEMO_MAX_LENGTH}
              </span>
              <button type="button" className="memo-save-btn" data-testid="memo-save-btn" disabled={!canSave} onClick={handleSaveLocal}>
                {t('memoSave')}
              </button>
            </div>
          </div>

          <div className="memo-section-head">
            <span className="memo-section-title">{t('sheetMemoTitle')}</span>
            <span className="memo-local-badge" data-fs-lock>
              {t('memoLocalBadge')}
            </span>
          </div>

          {memos.length === 0 ? (
            <p className="tab-empty" data-testid="memo-empty">
              {t('memoEmpty')}
            </p>
          ) : (
            <ul className="memo-list" data-testid="memo-list">
              {memos.map((m) => (
                <li key={m.id} className="memo-item">
                  <div className="memo-item-text">
                    <p className="memo-text">{m.text}</p>
                    <span className="memo-stamp" data-fs-lock>
                      {formatStamp(m.createdAt)}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="memo-del-btn"
                    data-testid="memo-delete"
                    aria-label={t('memoDeleteAria')}
                    title={t('memoDelete')}
                    onClick={() => onRemove(m.id)}
                  >
                    <Icon name="trash" size={17} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {!track ? null : isFirestore && track.visibility !== 'private' ? (
        <TrackComments t={t} track={track} user={user} onOpenAuth={onOpenAuth} onToast={onToast} />
      ) : (
        <div
          className="comment-stub"
          data-testid="comments-unavailable"
          data-reason={isFirestore ? 'private' : 'sample'}
        >
          <span className="comment-stub-title">
            <Icon name="memo" size={16} /> {t('commentTitle')}
          </span>
          <span className="comment-stub-desc">
            {isFirestore ? t('commentsPrivateNotice') : t('commentsSampleNotice')}
          </span>
          <span className="comment-stub-desc">
            {isFirestore ? t('commentsPrivateNoticeDesc') : t('commentsSampleNoticeDesc')}
          </span>
        </div>
      )}
    </div>
  );
}
