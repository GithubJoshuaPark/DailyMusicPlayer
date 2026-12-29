import { useEffect } from 'react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  desc?: string;
  /** PR #20 — 관리자 모드 경고 배지(예 `ADMIN`) */
  badge?: string;
  confirmLabel: string;
  cancelLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** 공통 확인 다이얼로그 — 되돌릴 수 없는 삭제 같은 동작 앞에서 한 번 더 묻는다 */
export function ConfirmDialog({ open, title, desc, badge, confirmLabel, cancelLabel, busy, onConfirm, onCancel }: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onCancel]);

  return (
    <div
      className={`modal-backdrop${open ? ' open' : ''}`}
      aria-hidden={open ? undefined : true}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        className={`modal confirm-modal glass-strong${badge ? ' is-admin' : ''}`}
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        data-testid="confirm-dialog"
        data-admin={badge ? 'true' : 'false'}
      >
        {badge && (
          <div className="confirm-admin-badge" data-testid="confirm-admin-badge" role="status">
            <span aria-hidden="true">⚠️</span> {badge}
          </div>
        )}
        <h2 className="modal-title confirm-title">{title}</h2>
        {desc && <p className="confirm-desc">{desc}</p>}
        <div className="confirm-actions">
          <button type="button" className="auth-btn ghost" data-testid="confirm-cancel" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </button>
          <button type="button" className="auth-btn danger-solid" data-testid="confirm-ok" disabled={busy} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
