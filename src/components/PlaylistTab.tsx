import { useMemo, useState } from 'react';
import { formatTime } from '../lib/lrc';
import type { AuthUser, Track, TrackVisibility } from '../types/dmp';
import type { Translate } from '../hooks/useI18n';
import { Icon } from './Icons';

interface PlaylistTabProps {
  t: Translate;
  tracks: Track[];
  currentIndex: number;
  isPlaying: boolean;
  source: 'sample' | 'firestore' | 'offline';
  user: AuthUser | null;
  /** 비공개 트랙(작성자 본인)의 인증된 자켓 object URL (track.id → blob URL) */
  jacketOverrides?: Record<string, string>;
  /** 공개 범위 전환·삭제 진행 중인 곡의 docId */
  busyDocId?: string | null;
  onSelect: (index: number) => void;
  onOpenUpload: () => void;
  onToggleVisibility: (track: Track) => void;
  onRequestDelete: (track: Track) => void;
}

export type PlaylistFilter = 'all' | 'public' | 'mine' | 'audio' | 'video';

const FILTERS: Array<{ id: PlaylistFilter; key: string }> = [
  { id: 'all', key: 'filterAll' },
  { id: 'public', key: 'filterPublic' },
  { id: 'mine', key: 'filterMine' },
  { id: 'audio', key: 'filterAudio' },
  { id: 'video', key: 'filterVideo' },
];

/** 샘플 트랙은 누구나 듣는 공개 · 오디오 트랙으로 취급한다 */
function visibilityOf(track: Track): TrackVisibility {
  if (track.source === 'sample') return 'public';
  return track.visibility === 'private' ? 'private' : 'public';
}

function matches(track: Track, q: string): boolean {
  if (!q) return true;
  const hay = [track.title, track.artist, track.album ?? '', track.memo ?? '', track.lrcText ?? ''].join(' ').toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((token) => hay.includes(token));
}

function matchesFilter(track: Track, filter: PlaylistFilter, uid: string | null): boolean {
  switch (filter) {
    case 'public':
      return visibilityOf(track) === 'public';
    case 'mine':
      return !!uid && track.source === 'firestore' && track.authorUid === uid;
    case 'audio':
      return (track.mediaType ?? 'audio') === 'audio';
    case 'video':
      return track.mediaType === 'video';
    case 'all':
    default:
      return true;
  }
}

export function PlaylistTab({
  t,
  tracks,
  currentIndex,
  isPlaying,
  source,
  user,
  jacketOverrides,
  busyDocId,
  onSelect,
  onOpenUpload,
  onToggleVisibility,
  onRequestDelete,
}: PlaylistTabProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<PlaylistFilter>('all');
  const q = query.trim();
  const uid = user?.uid ?? null;

  const filtered = useMemo(() => {
    const out: Array<{ track: Track; index: number }> = [];
    tracks.forEach((track, index) => {
      if (!matchesFilter(track, filter, uid)) return;
      if (!matches(track, q)) return;
      out.push({ track, index });
    });
    return out;
  }, [tracks, q, filter, uid]);

  const narrowed = !!q || filter !== 'all';

  return (
    <div className="tab-body" data-testid="playlist-tab">
      <div className="playlist-top">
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
        <button type="button" className="upload-open-btn" data-testid="upload-open-btn" aria-label={t('uploadOpenAria')} onClick={onOpenUpload}>
          {t('uploadOpen')}
        </button>
      </div>

      <div className="filter-chips" role="group" aria-label={t('filterAria')} data-testid="playlist-filters">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            className={`filter-chip${filter === f.id ? ' active' : ''}`}
            data-testid={`filter-${f.id}`}
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
          >
            {t(f.key)}
          </button>
        ))}
      </div>

      <div className="list-meta-row">
        <span className="list-count" data-testid="playlist-count">
          {narrowed ? `${t('trackCount', { n: filtered.length })} / ${t('trackCount', { n: tracks.length })}` : t('trackCount', { n: tracks.length })}
        </span>
        <span className="source-chip" data-testid="playlist-source" data-source={source}>
          {source === 'firestore' ? t('sourceFirestore') : source === 'offline' ? t('sourceOffline') : t('sourceSample')}
        </span>
      </div>

      {filtered.length === 0 ? (
        <p className="tab-empty" data-testid="playlist-empty">
          {narrowed ? t('playlistEmptyFilter') : t('searchEmpty')}
        </p>
      ) : (
        <ul className="track-list" data-testid="playlist-list">
          {filtered.map(({ track, index }) => {
            const active = index === currentIndex;
            const vis = visibilityOf(track);
            const isFirestore = track.source === 'firestore';
            const mine = isFirestore && !!uid && track.authorUid === uid;
            const isVideo = track.mediaType === 'video';
            const jacket = jacketOverrides && jacketOverrides[track.id] ? jacketOverrides[track.id] : isFirestore && vis === 'private' ? '' : track.jacketSrc;
            const sub = [track.artist, track.album].filter(Boolean).join(' · ');
            const busy = !!busyDocId && busyDocId === track.docId;
            return (
              <li key={track.id} className="track-item" data-testid={`track-item-${index}`}>
                <button
                  type="button"
                  className={`track-row${active ? ' is-active' : ''}`}
                  data-testid={`track-row-${index}`}
                  data-active={active ? 'true' : 'false'}
                  aria-current={active ? 'true' : undefined}
                  onClick={() => onSelect(index)}
                >
                  <span className="track-thumb">
                    {jacket ? <img src={jacket} alt="" loading="lazy" draggable={false} /> : <Icon name="music" size={20} />}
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
                    <span className="track-row-sub">
                      {isFirestore && (
                        <span className="vis-chip" data-testid={`track-vis-${index}`} data-vis={vis}>
                          {vis === 'private' ? '🔒' : '🌐'}
                        </span>
                      )}
                      {isVideo && (
                        <span className="vid-chip" data-testid={`track-video-chip-${index}`} data-fs-lock>
                          🎬
                        </span>
                      )}
                      {sub || (!isFirestore ? t('appName') : t('sourceFirestore'))}
                    </span>
                  </span>
                  <span className="track-row-side">
                    {active && <span className="playing-chip">{t('playingNow')}</span>}
                    {track.source === 'sample' && <span className="sample-chip">{t('sampleBadge')}</span>}
                    <span className="track-dur" data-fs-lock>
                      {typeof track.durationSec === 'number' && track.durationSec > 0 ? formatTime(track.durationSec) : t('trackNoDuration')}
                    </span>
                  </span>
                </button>
                {mine && (
                  <div className="track-own-actions" data-testid={`track-own-actions-${index}`}>
                    <button
                      type="button"
                      className="own-action-btn"
                      data-testid={`track-vis-toggle-${index}`}
                      data-next={vis === 'private' ? 'public' : 'private'}
                      disabled={busy}
                      onClick={() => onToggleVisibility(track)}
                    >
                      {vis === 'private' ? t('visToggleToPublic') : t('visToggleToPrivate')}
                    </button>
                    <button
                      type="button"
                      className="own-action-btn danger"
                      data-testid={`track-delete-${index}`}
                      disabled={busy}
                      onClick={() => onRequestDelete(track)}
                    >
                      <Icon name="trash" size={14} />
                      <span>{t('trackDelete')}</span>
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
