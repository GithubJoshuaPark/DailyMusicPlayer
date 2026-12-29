/**
 * LyricsModal — 읽기 전용 가사 보기 모달 (PR #24)
 *
 *  · 현재 재생 중인 곡을 멈추지 않고, 플레이리스트의 어느 곡 가사든 바로 열어 본다.
 *  · 상단: 곡 제목 · 아티스트 · (있으면) 성구 `verseRef` 배지 · 닫기(×)
 *  · 본문: LRC 타임코드를 제거한 줄바꿈 가사(일반 텍스트 가사는 그대로) · 세로 스크롤
 *    - 가로 스크롤·좌우 흔들림 잠금: overflow-x: hidden · overscroll-behavior-x: none · touch-action: pan-y
 *  · 하단: 복사(클립보드 + 토스트 피드백) · 닫기
 *  · 상태: 로딩 / 성공 / 가사 없음(`hasLyrics === false` 또는 빈 가사) / 실패(다시 시도)
 *  · 캐시: `mediaCache.loadLrcForTrack` → 기존 IndexedDB `dmp_media_cache_v1` `lrc` 레코드 재사용.
 *    성공(비어 있지 않은 본문)일 때만 저장하고, 실패는 절대 빈 가사로 캐시하지 않는다.
 */

import { useEffect, useMemo, useState } from 'react';
import type { Track } from '../types/dmp';
import type { Translate } from '../hooks/useI18n';
import { parseLrc } from '../lib/lrc';
import { loadLrcForTrack } from '../lib/mediaCache';
import type { ToastTone } from './Toast';
import { Icon } from './Icons';

interface LyricsModalProps {
  open: boolean;
  /** 가사를 볼 곡 — 현재 재생 중인 곡과 달라도 된다 */
  track: Track | null;
  t: Translate;
  onClose: () => void;
  onToast: (text: string, tone?: ToastTone) => void;
}

type LoadState = 'loading' | 'ready' | 'empty' | 'error';

/** 클립보드 폴백 — 보안 컨텍스트 · Clipboard API 가 없을 때 textarea + execCommand */
function fallbackCopy(text: string): boolean {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function LyricsModal({ open, track, t, onClose, onToast }: LyricsModalProps) {
  const [state, setState] = useState<LoadState>('loading');
  const [lines, setLines] = useState<string[]>([]);
  const [retryTick, setRetryTick] = useState(0);

  const trackKey = track?.id ?? '';
  const lrcSourceKey = track ? `${track.lrcUrl ?? ''}|${track.lrcText ? 'inline' : ''}|${track.updatedAt ?? ''}|${track.hasLyrics ?? ''}` : '';

  useEffect(() => {
    if (!open || !track) return undefined;
    let alive = true;
    setState('loading');
    setLines([]);
    void loadLrcForTrack(track)
      .then((res) => {
        if (!alive) return;
        if (res.status === 'ok') {
          const parsed = parseLrc(res.text);
          const out = parsed.lines.map((l) => l.text).filter((s) => s.trim().length > 0);
          if (out.length) {
            setLines(out);
            setState('ready');
          } else {
            setState('empty');
          }
          return;
        }
        if (res.status === 'empty' || res.status === 'none') {
          setState('empty');
        } else {
          setState('error');
        }
      })
      .catch(() => {
        if (alive) setState('error');
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, trackKey, lrcSourceKey, retryTick]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const plainText = useMemo(() => lines.join('\n'), [lines]);

  const handleCopy = async (): Promise<void> => {
    if (!plainText) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(plainText);
        onToast(t('lyricsCopied'), 'success');
        return;
      }
    } catch {
      /* Clipboard API 실패 → 아래 폴백 */
    }
    if (fallbackCopy(plainText)) {
      onToast(t('lyricsCopied'), 'success');
    } else {
      onToast(t('lyricsCopyError'), 'error');
    }
  };

  const artist = track?.artist ?? '';
  const verseRef = track?.verseRef ?? '';

  return (
    <div
      className={`modal-backdrop lyrics-modal-backdrop${open ? ' open' : ''}`}
      aria-hidden={open ? undefined : true}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal lyrics-modal glass-strong"
        role="dialog"
        aria-modal="true"
        aria-label={t('lyricsModalAria')}
        data-testid="lyrics-modal"
        data-state={state}
      >
        <div className="lyrics-modal-head">
          <div className="lyrics-modal-meta">
            <h2 className="modal-title lyrics-modal-title" data-testid="lyrics-modal-title">
              {track?.title ?? ''}
            </h2>
            {(artist || verseRef) && (
              <div className="lyrics-modal-sub">
                {artist && (
                  <span className="lyrics-modal-artist" data-testid="lyrics-modal-artist">
                    {artist}
                  </span>
                )}
                {verseRef && (
                  <span className="lyrics-modal-verse" data-testid="lyrics-modal-verse">
                    {verseRef}
                  </span>
                )}
              </div>
            )}
          </div>
          <button type="button" className="icon-btn subtle lyrics-modal-x" data-testid="lyrics-modal-close" aria-label={t('sheetClose')} onClick={onClose}>
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="lyrics-modal-body" data-testid="lyrics-modal-body" data-state={state}>
          {state === 'loading' && (
            <p className="lyrics-modal-status" role="status" data-testid="lyrics-modal-loading">
              {t('lyricsLoading')}
            </p>
          )}
          {state === 'error' && (
            <div className="lyrics-modal-status lyrics-modal-error" role="alert" data-testid="lyrics-modal-error">
              <p className="lyrics-modal-error-text">{t('lyricsLoadError')}</p>
              <button
                type="button"
                className="lyrics-modal-retry"
                data-testid="lyrics-modal-retry"
                onClick={() => setRetryTick((n) => n + 1)}
              >
                {t('lyricsRetry')}
              </button>
            </div>
          )}
          {state === 'empty' && (
            <p className="lyrics-modal-status" data-testid="lyrics-modal-empty">
              {t('lyricsNone')}
            </p>
          )}
          {state === 'ready' && (
            <div className="lyrics-modal-lines" data-testid="lyrics-modal-text" data-lines={lines.length}>
              {lines.map((line, i) => (
                <p key={`${i}-${line.slice(0, 12)}`} className="lyrics-modal-line" data-testid={`lyrics-modal-line-${i}`}>
                  {line}
                </p>
              ))}
            </div>
          )}
        </div>

        <div className="lyrics-modal-foot">
          <button
            type="button"
            className="auth-btn primary lyrics-modal-copy"
            data-testid="lyrics-modal-copy"
            disabled={state !== 'ready'}
            onClick={() => void handleCopy()}
          >
            {t('lyricsCopy')}
          </button>
          <button type="button" className="auth-btn ghost" data-testid="lyrics-modal-footer-close" onClick={onClose}>
            {t('sheetClose')}
          </button>
        </div>
      </div>
    </div>
  );
}

export default LyricsModal;
