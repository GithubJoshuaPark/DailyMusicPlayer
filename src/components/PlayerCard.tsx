import type { MusicPlayerApi } from '../hooks/useMusicPlayer';
import { formatTime } from '../lib/lrc';
import type { RepeatMode } from '../types/dmp';
import type { Translate } from '../hooks/useI18n';
import { Icon } from './Icons';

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

  return (
    <section className="player glass" data-testid="player-card" aria-label={t('nowPlaying')}>
      <div className="jacket-stage" data-playing={isPlaying ? 'true' : 'false'}>
        <div className="jacket-aura" aria-hidden="true" />
        <div className="jacket-frame">
          {usingVideo && track?.videoSrc ? (
            <video ref={player.mediaRef} className="media-video" src={track.videoSrc} playsInline preload="metadata" data-testid="media-video" />
          ) : track && track.jacketSrc ? (
            <img
              className="jacket-img"
              data-testid="jacket-img"
              src={track.jacketSrc}
              alt={t('jacketAlt', { title: track.title })}
              draggable={false}
            />
          ) : track ? (
            <div className="jacket-empty" data-testid="jacket-empty" role="img" aria-label={t('jacketPlaceholder')}>
              <Icon name="jacket" size={54} />
              <span>{track.source === 'firestore' && track.visibility === 'private' && !track.audioSrc ? t('mediaLoading') : t('jacketPlaceholder')}</span>
            </div>
          ) : null}
        </div>
        {canUseVideo && (
          <button type="button" className="video-chip" data-testid="video-toggle" onClick={player.toggleVideoMode}>
            <Icon name={usingVideo ? 'jacket' : 'video'} size={14} />
            <span>{usingVideo ? t('videoToggleToJacket') : t('videoToggleToVideo')}</span>
          </button>
        )}
        {track && !usingVideo && track.audioSrc ? (
          <audio ref={player.mediaRef} className="media-audio" src={track.audioSrc} preload="metadata" data-testid="media-audio" />
        ) : null}
      </div>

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
          <Icon name={isPlaying ? 'pause' : 'play'} size={30} />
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
    </section>
  );
}
