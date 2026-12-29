import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { AuthUser, Track, TrackVisibility } from '../types/dmp';
import type { Translate } from '../hooks/useI18n';
import { Icon } from './Icons';
import { SwipeTrackRow } from './SwipeTrackRow';

interface PlaylistTabProps {
  t: Translate;
  tracks: Track[];
  currentIndex: number;
  isPlaying: boolean;
  source: 'sample' | 'firestore' | 'offline';
  user: AuthUser | null;
  /** PR #20 — 관리자 이중 판별(Custom Claim admin + user_profile.roles admin) 결과 */
  isAdmin?: boolean;
  /** 비공개 트랙(작성자 본인)의 인증된 자켓 object URL (track.id → blob URL) */
  jacketOverrides?: Record<string, string>;
  /** 공개 범위 전환·삭제 진행 중인 곡의 docId */
  busyDocId?: string | null;
  onSelect: (index: number) => void;
  onOpenUpload: () => void;
  onToggleVisibility: (track: Track) => void;
  /** PR #23 — 본인/관리자 곡 `✏️ 수정` → 곡 정보 수정 시트 */
  onRequestEdit: (track: Track) => void;
  onRequestDelete: (track: Track) => void;
  /** PR #24 — 모든 곡 `📄 가사` → 읽기 전용 가사 모달 */
  onRequestLyrics: (track: Track) => void;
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
  isAdmin,
  jacketOverrides,
  busyDocId,
  onSelect,
  onOpenUpload,
  onToggleVisibility,
  onRequestEdit,
  onRequestDelete,
  onRequestLyrics,
}: PlaylistTabProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<PlaylistFilter>('all');
  /** PR #16 — 스와이프 액션 트레이가 열린 행(곡 id). 동시에 최대 1행만 열린다. */
  const [openId, setOpenId] = useState<string | null>(null);
  const q = query.trim();
  const uid = user?.uid ?? null;

  // 검색어·필터가 바뀌면 목록이 바뀌므로 열린 트레이를 닫는다
  useEffect(() => {
    setOpenId(null);
  }, [q, filter]);

  const handleOpenChange = useCallback((open: boolean, id: string) => {
    setOpenId((prev) => (open ? id : prev === id ? null : prev));
  }, []);

  const handleCloseAll = useCallback(() => {
    setOpenId(null);
  }, []);

  const handleSwipeStart = useCallback((id: string) => {
    setOpenId((prev) => (prev === id ? prev : null));
  }, []);

  /** 트레이 바깥(검색 · 필터 · 빈 영역 등)을 누르면 닫는다 — 행 내부는 행의 클릭 핸들러가 판단한다 */
  const handleBodyPointerDown = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const target = e.target as Element | null;
    if (target && target.closest('.track-swipe')) return;
    setOpenId((prev) => (prev === null ? prev : null));
  }, []);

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
    <div className="tab-body" data-testid="playlist-tab" onPointerDown={handleBodyPointerDown}>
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
            /** PR #20 — 관리자타인 Firestore 곡(샘플 제외) → 같은 스와이프 트레이로 공개 범위 전환 + 관리자 삭제 */
            const admin = isFirestore && !mine && !!isAdmin;
            const jacket = jacketOverrides && jacketOverrides[track.id] ? jacketOverrides[track.id] : isFirestore && vis === 'private' ? '' : track.jacketSrc;
            const busy = !!busyDocId && busyDocId === track.docId;
            return (
              <SwipeTrackRow
                key={track.id}
                t={t}
                track={track}
                index={index}
                active={active}
                isPlaying={isPlaying}
                mine={mine}
                admin={admin}
                vis={vis}
                jacket={jacket}
                busy={busy}
                open={openId === track.id}
                anyOpen={openId !== null}
                onOpenChange={handleOpenChange}
                onCloseAll={handleCloseAll}
                onSwipeStart={handleSwipeStart}
                onSelect={onSelect}
                onToggleVisibility={onToggleVisibility}
                onRequestEdit={onRequestEdit}
                onRequestDelete={onRequestDelete}
                onRequestLyrics={onRequestLyrics}
              />
            );
          })}
        </ul>
      )}
    </div>
  );
}
