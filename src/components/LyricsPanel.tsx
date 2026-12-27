import { useEffect, useRef } from 'react';
import type { LyricLine } from '../types/dmp';
import type { Translate } from '../hooks/useI18n';

interface LyricsPanelProps {
  t: Translate;
  lines: LyricLine[];
  activeIndex: number;
  onJump: (timeSec: number) => void;
  /** 타임스탬프 없는 일반 텍스트 가사(.txt 폴백) — 싱크 하이라이트·탭 점프 없이 전체 줄을 같은 밝기로 표시 */
  plain?: boolean;
}

/**
 * 실시간 싱크 가사 패널
 *  - 현재 시각의 줄을 하이라이트 + 중앙으로 자동 스크롤(사용자가 직접 스크롤한 뒤 4초간은 양보)
 *  - 가사 줄을 탭하면 그 시점으로 점프(onJump → player.seek)
 */
export function LyricsPanel({ t, lines, activeIndex, onJump, plain = false }: LyricsPanelProps) {
  const listRef = useRef<HTMLOListElement | null>(null);
  const manualUntilRef = useRef(0);

  useEffect(() => {
    if (activeIndex < 0) return;
    if (Date.now() < manualUntilRef.current) return;
    const list = listRef.current;
    if (!list) return;
    const el = list.querySelector<HTMLElement>(`.lyric-line[data-index="${activeIndex}"]`);
    if (!el) return;
    const top = el.offsetTop - list.clientHeight / 2 + el.offsetHeight / 2;
    try {
      list.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    } catch {
      list.scrollTop = Math.max(0, top);
    }
  }, [activeIndex]);

  const markManual = (): void => {
    manualUntilRef.current = Date.now() + 4000;
  };

  return (
    <section className="lyrics glass" aria-label={t('lyricsAria')} data-testid="lyrics-panel">
      <div className="lyrics-head">
        <span className="lyrics-title">
          <span aria-hidden="true">♪</span> {t('lyricsTitle')}
        </span>
        <span className="lyrics-hint">{t('lyricsHint')}</span>
      </div>
      {lines.length === 0 ? (
        <p className="lyrics-empty" data-testid="lyrics-empty">
          {t('lyricsEmpty')}
        </p>
      ) : (
        <ol className="lyrics-list" ref={listRef} data-testid="lyrics-list" onWheel={markManual} onTouchMove={markManual} onPointerDown={markManual}>
          {lines.map((line, i) => {
            const state = plain ? 'plain' : i === activeIndex ? 'active' : i < activeIndex ? 'past' : 'upcoming';
            return (
              <li key={`${line.time.toFixed(2)}-${i}`} className="lyric-item">
                <button
                  type="button"
                  className={`lyric-line is-${state}`}
                  data-index={i}
                  data-time={line.time.toFixed(2)}
                  data-state={state}
                  aria-current={i === activeIndex ? 'true' : undefined}
                  onClick={plain ? undefined : () => onJump(line.time)}
                >
                  {line.text}
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
