import { useEffect, useRef, useState } from 'react';
import type { MusicPlayerApi } from '../hooks/useMusicPlayer';
import { formatTime } from '../lib/lrc';
import type { RepeatMode } from '../types/dmp';
import type { Translate } from '../hooks/useI18n';
import { Icon } from './Icons';
import { DmpEqualizer } from './DmpEqualizer';

export function repeatLabelKey(mode: RepeatMode): string {
  if (mode === 'one') return 'repeatOne';
  if (mode === 'all') return 'repeatAll';
  return 'repeatOff';
}

export function repeatShortKey(mode: RepeatMode): string {
  if (mode === 'one') return 'repeatShortOne';
  if (mode === 'all') return 'repeatShortAll';
  return 'repeatShortOff';
}

interface PlayerCardProps {
  player: MusicPlayerApi;
  t: Translate;
  onCycleRepeat: () => void;
  onCycleRate: () => void;
}

export function PlayerCard({ player, t, onCycleRepeat, onCycleRate }: PlayerCardProps) {
  const { track, isPlaying, currentTime, duration, repeat, rate, canUseVideo, usingVideo, errorKey } = player;
  const pct = duration > 0 ? Math.max(0, Math.min(100, (currentTime / duration) * 100)) : 0;
  const repeatText = t(repeatLabelKey(repeat));
  const sub = [track?.artist, track?.album].filter(Boolean).join(' · ');
  // PR #5 — 자켓이 있고 영상 모드가 아니면 정사각 액자를 걷어내고 카드 전체를 자켓으로 채운다(풀블리드 배경).
  // 검정 스크림 없이 자켓을 맑게 보여 주고, 트랙 그룹(메타·에러·시크바·컨트롤)은 카드 안쪽
  // 반투명 프로스트 유리판(.player-glass-panel)에 담는다.
  // 자켓이 없거나 영상 재생 중(usingVideo)이면 기존 유리 카드 + 정사각 액자 레이아웃 그대로.
  const hasJacketBg = !!(track && track.jacketSrc && !usingVideo);

  /* PR #12 — 자켓 이미지가 바뀔 때 이전 자켓 fade-out + 새 자켓 fade-in (0.65s 크로스페이드) */
  const activeJacket = hasJacketBg && track ? track.jacketSrc : '';
  const [prevJacket, setPrevJacket] = useState<string | null>(null);
  const [jacketFadeSeq, setJacketFadeSeq] = useState(0);
  const [jacketFading, setJacketFading] = useState(false);
  const prevJacketRef = useRef(activeJacket);
  useEffect(() => {
    const prev = prevJacketRef.current;
    if (prev === activeJacket) return undefined;
    prevJacketRef.current = activeJacket;
    if (prev && activeJacket) {
      setPrevJacket(prev);
      setJacketFadeSeq((n) => n + 1);
      setJacketFading(true);
      const timer = window.setTimeout(() => {
        setPrevJacket(null);
        setJacketFading(false);
      }, 700);
      return () => window.clearTimeout(timer);
    }
    setPrevJacket(null);
    setJacketFading(false);
    return undefined;
  }, [activeJacket]);

  return (
    <section
      className={`player glass${hasJacketBg ? ' has-jacket-bg' : ''}`}
      data-testid="player-card"
      data-bg-mode={hasJacketBg ? 'true' : 'false'}
      data-playing={isPlaying ? 'true' : 'false'}
      aria-label={t('nowPlaying')}
    >
      {hasJacketBg && track ? (
        <>
          {prevJacket && prevJacket !== track.jacketSrc && (
            <img
              className="player-bg-img is-leaving"
              data-testid="jacket-img-prev"
              src={prevJacket}
              alt=""
              aria-hidden="true"
              draggable={false}
            />
          )}
          <img
            key={`${track.jacketSrc}:${jacketFadeSeq}`}
            className={`player-bg-img${jacketFading ? ' is-entering' : ''}`}
            data-testid="jacket-img"
            data-fade={jacketFading ? 'in' : 'idle'}
            src={track.jacketSrc}
            alt={t('jacketAlt', { title: track.title })}
            draggable={false}
          />
        </>
      ) : null}
      <div className={`jacket-stage${hasJacketBg ? ' is-bg-mode' : ''}`} data-playing={isPlaying ? 'true' : 'false'}>
        {!hasJacketBg && (
          <>
            <div className="jacket-aura" aria-hidden="true" />
            <div className="jacket-frame">
              {usingVideo && track?.videoSrc ? (
                <video ref={player.mediaRef} className="media-video" src={track.videoSrc} playsInline preload="metadata" data-testid="media-video" />
              ) : track ? (
                <div className="jacket-empty" data-testid="jacket-empty" role="img" aria-label={t('jacketPlaceholder')}>
                  <Icon name="jacket" size={54} />
                  <span>{track.source === 'firestore' && track.visibility === 'private' && !track.audioSrc ? t('mediaLoading') : t('jacketPlaceholder')}</span>
                </div>
              ) : null}
            </div>
          </>
        )}
        {canUseVideo && (
          <button type="button" className="video-chip" data-testid="video-toggle" onClick={player.toggleVideoMode}>
            <Icon name={usingVideo ? 'jacket' : 'video'} size={14} />
            <span>{usingVideo ? t('videoToggleToJacket') : t('videoToggleToVideo')}</span>
          </button>
        )}
        {/* PR #7 — iOS Safari 가 한 번 unlock 한 <audio> 인스턴스를 끝까지 유지하도록 상시 마운트(언마운트/재마운트 금지).
            src 는 useMusicPlayer 가 el.src 로 직접 관리한다(동기 전환 + React 재렌더의 src 덮어쓰기·재로딩 방지).
            track.audioSrc 가 잠시 비어 있어도(비공개 트랙 해석 중) 요소는 그대로 남는다. */}
        {track && !usingVideo ? (
          <audio ref={player.mediaRef} className="media-audio" preload="metadata" playsInline data-testid="media-audio" data-audio-src={track.audioSrc || undefined} />
        ) : null}
      </div>

      <div className={`player-track-group${hasJacketBg ? ' player-glass-panel' : ''}`} data-testid="player-track-group">
        <div className="track-meta">
          <div className="track-meta-text">
            <div className="now-playing-row">
              <span className="eq" data-on={isPlaying ? 'true' : 'false'} aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
              </span>
              <span className="now-playing-label">{t('nowPlaying')}</span>
              {track?.source === 'sample' && <span className="sample-chip">{t('sampleBadge')}</span>}
            </div>
            <h1 className="track-title" data-testid="track-title">
              {track?.title ?? t('appName')}
            </h1>
            {sub && (
              <p className="track-sub" data-testid="track-sub">
                {sub}
              </p>
            )}
          </div>
        </div>

        {errorKey && (
          <p className="player-error" role="alert" data-testid="player-error">
            {t(errorKey)}
          </p>
        )}

        <div className="progress-row">
          <span className="time-label" data-testid="time-current">
            {formatTime(currentTime)}
          </span>
          <input
            type="range"
            className="seek"
            data-testid="seek"
            min={0}
            max={duration > 0 ? duration : 1}
            step={0.1}
            value={Math.min(currentTime, duration > 0 ? duration : 1)}
            onChange={(e) => player.seek(Number(e.target.value))}
            aria-label={t('seekAria')}
            aria-valuetext={`${formatTime(currentTime)} / ${formatTime(duration)}`}
            style={{ ['--pct' as string]: `${pct}%` }}
          />
          <span className="time-label" data-testid="time-duration">
            {formatTime(duration)}
          </span>
        </div>

        <div className="controls">
          <button
            type="button"
            className={`ctrl ctrl-mini${repeat !== 'off' ? ' is-on' : ''}`}
            data-testid="repeat-btn"
            data-mode={repeat}
            aria-label={`${t('repeatAria')}: ${repeatText}`}
            title={`${t('repeatAria')}: ${repeatText}`}
            onClick={onCycleRepeat}
          >
            <span className="ctrl-icon-wrap">
              <Icon name="repeat" size={19} />
              {repeat === 'one' && (
                <span className="rep-badge" data-fs-lock aria-hidden="true">
                  1
                </span>
              )}
              {repeat === 'all' && (
                <span className="rep-badge" data-fs-lock aria-hidden="true">
                  ∞
                </span>
              )}
            </span>
            <span className="ctrl-caption" data-fs-lock>
              {t(repeatShortKey(repeat))}
            </span>
          </button>

          <button type="button" className="ctrl ctrl-nav" data-testid="prev-btn" aria-label={t('prevAria')} title={t('prevAria')} onClick={player.prev}>
            <Icon name="prev" size={22} />
          </button>

          <button
            type="button"
            className="ctrl play-btn"
            data-testid="play-btn"
            data-playing={isPlaying ? 'true' : 'false'}
            aria-label={isPlaying ? t('pauseAria') : t('playAria')}
            aria-pressed={isPlaying}
            title={isPlaying ? t('pauseAria') : t('playAria')}
            onClick={player.togglePlay}
          >
            {/* PR #19 — 재생 중에는 ⏸ 대신 4바 미니 이퀄라이저 · 정지 상태는 기존 ▶ 그대로.
                버튼 크기·그라디언트·aria-label·탭 시 Pause(currentTime 유지) 동작은 100% 그대로. */}
            {isPlaying ? <DmpEqualizer /> : <Icon name="play" size={30} />}
          </button>

          <button type="button" className="ctrl ctrl-nav" data-testid="next-btn" aria-label={t('nextAria')} title={t('nextAria')} onClick={player.next}>
            <Icon name="next" size={22} />
          </button>

          <button
            type="button"
            className={`ctrl ctrl-mini${rate !== 1 ? ' is-on' : ''}`}
            data-testid="speed-btn"
            data-rate={rate}
            aria-label={`${t('speedAria')} ${rate}×`}
            title={`${t('speedAria')} ${rate}×`}
            onClick={onCycleRate}
          >
            <span className="speed-value" data-fs-lock>
              {rate}×
            </span>
            <span className="ctrl-caption" data-fs-lock>
              {t('speedShort')}
            </span>
          </button>
        </div>
      </div>
    </section>
  );
}
