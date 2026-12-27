import { useEffect } from 'react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  desc?: string;
  confirmLabel: string;
  cancelLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** 공통 확인 다이얼로그 — 되돌릴 수 없는 삭제 같은 동작 앞에서 한 번 더 묻는다 */
export function ConfirmDialog({ open, title, desc, confirmLabel, cancelLabel, busy, onConfirm, onCancel }: ConfirmDialogProps) {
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
      <div className="modal confirm-modal glass-strong" role="alertdialog" aria-modal="true" aria-label={title} data-testid="confirm-dialog">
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
