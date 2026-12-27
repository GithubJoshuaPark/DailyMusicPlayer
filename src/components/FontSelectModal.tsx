import { useEffect } from 'react';
import type { Translate } from '../hooks/useI18n';
import { fontDisplayDesc, fontDisplayName, type FontOption } from '../hooks/useFontSelect';

interface FontSelectModalProps {
  open: boolean;
  t: Translate;
  fonts: FontOption[];
  fontId: string;
  onPick: (id: string) => void;
  onClose: () => void;
}

/** 글씨체 선택 시트 (손글씨 6종 + 기본 정자체) — 손글씨체는 앱 전체 기본 Bold(700) */
export function FontSelectModal({ open, t, fonts, fontId, onPick, onClose }: FontSelectModalProps) {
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
      className={`fs-backdrop${open ? ' open' : ''}`}
      aria-hidden={open ? undefined : true}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="fs-sheet glass-strong" role="dialog" aria-modal="true" aria-label={t('fontSelectAria')} data-testid="font-modal">
        <div className="fs-head">
          <h2 className="fs-title">{t('fontSelectTitle')}</h2>
          <button type="button" className="fs-close" data-testid="font-close" onClick={onClose}>
            {t('fontSelectClose')}
          </button>
        </div>
        <div className="fs-list">
          {fonts.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`fs-item${f.id === fontId ? ' active' : ''}`}
              data-testid={`font-item-${f.id}`}
              aria-pressed={f.id === fontId}
              onClick={() => onPick(f.id)}
            >
              <span className="fs-item-main">
                <span className="fs-sample" style={{ fontFamily: f.previewFamily }}>
                  건너온 아침 Aa
                </span>
                <span className="fs-desc">
                  {fontDisplayName(f, t)} · {fontDisplayDesc(f, t)}
                </span>
              </span>
              {f.id === fontId && (
                <span className="fs-check" aria-hidden="true">
                  ✓
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
