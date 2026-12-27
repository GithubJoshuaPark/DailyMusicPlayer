import { useState } from 'react';
import type { AuthUser, Memo, Track } from '../types/dmp';
import type { Translate } from '../hooks/useI18n';
import { MEMO_MAX_LENGTH } from '../hooks/useMemos';
import { Icon } from './Icons';

interface MemoTabProps {
  t: Translate;
  track: Track | null;
  user: AuthUser | null;
  memos: Memo[];
  onAdd: (text: string) => boolean;
  onRemove: (id: string) => void;
  onToast: (text: string) => void;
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

/** 메모 · 댓글 탭 — Step 1 은 Step 2 안내 + 이 기기에만 저장하는 미리보기 메모 */
export function MemoTab({ t, track, user, memos, onAdd, onRemove, onToast }: MemoTabProps) {
  const [text, setText] = useState('');
  const trimmed = text.trim();
  const tooLong = text.length > MEMO_MAX_LENGTH;
  const canSave = !!track && trimmed.length > 0 && !tooLong;

  const handleSave = (): void => {
    if (tooLong) {
      onToast(t('memoTooLong'));
      return;
    }
    if (!canSave) return;
    const ok = onAdd(text);
    if (ok) {
      setText('');
      onToast(t('memoSavedToast'));
    }
  };

  return (
    <div className="tab-body" data-testid="memo-tab">
      <div className="step2-card">
        <div className="step2-title">
          <span className="step2-badge" data-fs-lock>
            Step 2
          </span>
          <span>{t('memoStep2Title')}</span>
        </div>
        <p className="step2-desc">{t('memoStep2Desc')}</p>
        {user && (
          <p className="step2-user" data-testid="memo-user-hint">
            <Icon name="user" size={14} /> {t('memoSignedInHint', { email: user.email || user.displayName || user.uid })}
          </p>
        )}
      </div>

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
          <button type="button" className="memo-save-btn" data-testid="memo-save-btn" disabled={!canSave} onClick={handleSave}>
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
              <button type="button" className="memo-del-btn" data-testid="memo-delete" aria-label={t('memoDeleteAria')} title={t('memoDelete')} onClick={() => onRemove(m.id)}>
                <Icon name="trash" size={17} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="comment-stub" data-testid="comment-stub">
        <span className="comment-stub-title">
          <Icon name="memo" size={16} /> {t('commentTitle')}
        </span>
        <span className="comment-stub-desc">{t('commentComingSoon')}</span>
      </div>
    </div>
  );
}
