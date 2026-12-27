import { useMemo, useState } from 'react';
import { formatTime } from '../lib/lrc';
import type { Track } from '../types/dmp';
import type { Translate } from '../hooks/useI18n';
import { Icon } from './Icons';

interface PlaylistTabProps {
  t: Translate;
  tracks: Track[];
  currentIndex: number;
  isPlaying: boolean;
  source: 'sample' | 'firestore';
  onSelect: (index: number) => void;
}

function matches(track: Track, q: string): boolean {
  if (!q) return true;
  const hay = [track.title, track.artist, track.album ?? '', track.lrcText ?? ''].join(' ').toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((token) => hay.includes(token));
}

export function PlaylistTab({ t, tracks, currentIndex, isPlaying, source, onSelect }: PlaylistTabProps) {
  const [query, setQuery] = useState('');
  const q = query.trim();
  const filtered = useMemo(() => {
    const out: Array<{ track: Track; index: number }> = [];
    tracks.forEach((track, index) => {
      if (matches(track, q)) out.push({ track, index });
    });
    return out;
  }, [tracks, q]);

  return (
    <div className="tab-body" data-testid="playlist-tab">
      <div className="search-box">
        <Icon name="search" size={17} className="search-icon" />
        <input
          type="search"
          className="search-input"
          data-testid="playlist-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('searchPlaceholder')}
          aria-label={t('searchAria')}
          autoComplete="off"
          spellCheck={false}
        />
        {query && (
          <button type="button" className="search-clear" aria-label={t('sheetClose')} onClick={() => setQuery('')}>
            <Icon name="close" size={14} />
          </button>
        )}
      </div>

      <div className="list-meta-row">
        <span className="list-count" data-testid="playlist-count">
          {q ? `${t('trackCount', { n: filtered.length })} / ${t('trackCount', { n: tracks.length })}` : t('trackCount', { n: tracks.length })}
        </span>
        <span className="source-chip" data-testid="playlist-source" data-source={source}>
          {source === 'firestore' ? t('sourceFirestore') : t('sourceSample')}
        </span>
      </div>

      {filtered.length === 0 ? (
        <p className="tab-empty" data-testid="playlist-empty">
          {t('searchEmpty')}
        </p>
      ) : (
        <ul className="track-list" data-testid="playlist-list">
          {filtered.map(({ track, index }) => {
            const active = index === currentIndex;
            return (
              <li key={track.id}>
                <button
                  type="button"
                  className={`track-row${active ? ' is-active' : ''}`}
                  data-testid={`track-row-${index}`}
                  data-active={active ? 'true' : 'false'}
                  aria-current={active ? 'true' : undefined}
                  onClick={() => onSelect(index)}
                >
                  <span className="track-thumb">
                    {track.jacketSrc ? <img src={track.jacketSrc} alt="" loading="lazy" draggable={false} /> : <Icon name="music" size={20} />}
                  </span>
                  <span className="track-row-text">
                    <span className="track-row-title">
                      {track.title}
                      {active && isPlaying && (
                        <span className="eq eq-sm" data-on="true" aria-hidden="true">
                          <i />
                          <i />
                          <i />
                        </span>
                      )}
                    </span>
                    <span className="track-row-sub">{[track.artist, track.album].filter(Boolean).join(' · ') || t('appName')}</span>
                  </span>
                  <span className="track-row-side">
                    {active && <span className="playing-chip">{t('playingNow')}</span>}
                    {track.source === 'sample' && <span className="sample-chip">{t('sampleBadge')}</span>}
                    <span className="track-dur" data-fs-lock>
                      {typeof track.durationSec === 'number' && track.durationSec > 0 ? formatTime(track.durationSec) : t('trackNoDuration')}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
