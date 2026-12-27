export type ToastTone = 'info' | 'success' | 'warn' | 'error';

export interface ToastState {
  id: number;
  text: string;
  tone: ToastTone;
}

/** 유리 알약 토스트 — 2.4초 뒤 자동으로 사라진다(App 의 타이머) */
export function Toast({ toast }: { toast: ToastState | null }) {
  return (
    <div className={`dmp-toast${toast ? ' show' : ''}`} data-tone={toast?.tone ?? 'info'} role="status" aria-live="polite" data-testid="toast" data-fs-lock="1">
      {toast?.text ?? ''}
    </div>
  );
}
