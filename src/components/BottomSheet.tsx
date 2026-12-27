import { useEffect, type ReactNode } from 'react';

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  testId?: string;
}

/** 공통 바텀 시트 — 바깥 탭 · Escape 로 닫는다. 닫혀 있어도 내용은 마운트 유지(입력 상태 보존) */
export function BottomSheet({ open, onClose, children, testId = 'bottom-sheet' }: BottomSheetProps) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <div
      className={`sheet-backdrop${open ? ' open' : ''}`}
      aria-hidden={open ? undefined : true}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet glass-strong" role="dialog" aria-modal="true" data-testid={testId}>
        {children}
      </div>
    </div>
  );
}
