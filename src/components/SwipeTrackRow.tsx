import { useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { formatTime } from '../lib/lrc';
import type { Track, TrackVisibility } from '../types/dmp';
import type { Translate } from '../hooks/useI18n';
import { Icon } from './Icons';

/**
 * PR #16 — 플레이리스트 트랙 행 (좌우 스와이프 액션 트레이)
 * PR #24 — 모든 곡 행으로 확장: `📄 가사` 읽기 전용 가사 모달
 *
 *  - 본인 곡(`mine`) 또는 관리자 타인 곡(`admin`): `←` 스와이프/`⋯` 트레이에 4버튼 —
 *    `📄 가사` · `🔒 비공개/🌐 공개` · `✏️ 수정` · `삭제`(관리자 타인 곡은 `관리자 삭제`).
 *  - 일반/타인/샘플 곡(`!canManage`): `←` 스와이프와 우측 `⋯` 를 활성화하고 `📄 가사` 1버튼 트레이만 노출한다.
 *  - 세로 스크롤은 방해하지 않는다: 손가락이 8px 넘게 움직였을 때 `|dx| > |dy|` 이면 가로 스와이프,
 *    아니면 이번 제스처를 포기하고 브라우저 스크롤(`touch-action: pan-y`)에 양보한다.
 *  - 데스크톱·접근성 폴백: 모든 곡 우측 `⋯` 버튼(44×44 · `aria-expanded` · `aria-controls`)으로도 여닫는다.
 *  - `→` 방향 스와이프 · 같은 행/다른 행 탭 · 바깥 탭 → 트레이 닫힘 (동시에 최대 1행만 열림 — 열림 상태는 부모가 소유).
 *  - 삭제는 기존 `onRequestDelete` → `ConfirmDialog` 확인 절차를 그대로 거친다.
 *  - `prefers-reduced-motion: reduce` 는 CSS(`dmp.css`)에서 전환 시간을 0.01ms 로 줄여 즉시 이동한다.
 */

/** 가로/세로 축 판정 임계값(px) */
const AXIS_LOCK_PX = 8;
/** 트레이 폭 대비 이 비율 이상 끌면 열림, (1 - 비율) 이상 남겨 두면 닫힘 */
const OPEN_RATIO = 0.4;
/** 짧고 빠른 플릭 — 260ms 안에 24px 이상 움직이면 방향으로 판정 */
const FLICK_MS = 260;
const FLICK_PX = 24;
/** CSS `--swipe-tray-w` 를 읽지 못했을 때의 기본 트레이 폭(px) */
const FALLBACK_TRAY_W = 184;

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  /** 드래그 시작 시점의 기준 오프셋(닫힘 0 · 열림 -trayWidth) */
  base: number;
  startedAt: number;
  /** 가로 스와이프로 확정됐는지 */
  locked: boolean;
}

export interface SwipeTrackRowProps {
  t: Translate;
  track: Track;
  index: number;
  active: boolean;
  isPlaying: boolean;
  /** 작성자 본인 Firestore 곡 → 4버튼 트레이 (가사 + 비공개 전환 + 수정 + 삭제) */
  mine: boolean;
  /** PR #20 — 관리자가 타인 Firestore 곡을 관리(!isOwner && isAdmin) → 4버튼 트레이 (가사 + 비공개 전환 + 수정 + 관리자 삭제) */
  admin: boolean;
  vis: TrackVisibility;
  /** 표시할 자켓 URL (비공개는 인증 object URL · 없으면 빈 문자열) */
  jacket: string;
  /** 공개 범위 전환·삭제 진행 중 */
  busy: boolean;
  /** 이 행의 트레이가 열려 있는지 (동시에 최대 1행) */
  open: boolean;
  /** 어느 행이든 트레이가 열려 있는지 — 행 탭은 선택하지 않고 트레이만 닫는다 */
  anyOpen: boolean;
  onOpenChange: (open: boolean, id: string) => void;
  onCloseAll: () => void;
  /** 다른 행이 열린 채 이 행을 스와이프하기 시작하면 호출 — 부모가 다른 트레이를 닫는다 */
  onSwipeStart: (id: string) => void;
  onSelect: (index: number) => void;
  onToggleVisibility: (track: Track) => void;
  /** PR #23 — 곡 정보 수정 시트 열기 (본인 · 관리자 타인 곡만 노출) */
  onRequestEdit: (track: Track) => void;
  onRequestDelete: (track: Track) => void;
  /** PR #24 — 읽기 전용 가사 모달 열기 (모든 곡) */
  onRequestLyrics: (track: Track) => void;
}

export function SwipeTrackRow({
  t,
  track,
  index,
  active,
  isPlaying,
  mine,
  admin,
  vis,
  jacket,
  busy,
  open,
  anyOpen,
  onOpenChange,
  onCloseAll,
  onSwipeStart,
  onSelect,
  onToggleVisibility,
  onRequestEdit,
  onRequestDelete,
  onRequestLyrics,
}: SwipeTrackRowProps) {
  const swipeRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const justDraggedRef = useRef(false);
  const [dragging, setDragging] = useState(false);

  const isFirestore = track.source === 'firestore';
  const isVideo = track.mediaType === 'video';
  /** 본인 곡 또는 관리자 타인 곡 — 4버튼 트레이 (sample 곡은 둘 다 아님 → 가사 1버튼) */
  const canManage = mine || admin;
  const sub = [track.artist, track.album].filter(Boolean).join(' · ');
  const trayId = `track-actions-${track.id}`;

  const readTrayWidth = (): number => {
    const el = swipeRef.current;
    if (!el) return FALLBACK_TRAY_W;
    const n = parseFloat(getComputedStyle(el).getPropertyValue('--swipe-tray-w'));
    return Number.isFinite(n) && n > 0 ? n : FALLBACK_TRAY_W;
  };

  const clampOffset = (px: number, tw: number): number => Math.min(0, Math.max(-tw, px));

  // 열림 상태가 바뀌면(⋯ 버튼 · 다른 행 열기 · 바깥 탭 등) 드래그가 남긴 인라인 transform 을 지워
  // CSS 클래스(`.is-open` / 기본)가 위치와 전환을 맡게 한다.
  useLayoutEffect(() => {
    if (surfaceRef.current) surfaceRef.current.style.transform = '';
  }, [open]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    justDraggedRef.current = false;
    if (canManage && busy) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      base: open ? -readTrayWidth() : 0,
      startedAt: performance.now(),
      locked: false,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.locked) {
      if (Math.abs(dx) < AXIS_LOCK_PX && Math.abs(dy) < AXIS_LOCK_PX) return;
      // 세로 움직임이 더 크면 스크롤에 양보하고 이번 제스처를 포기한다(트레이 안 열림)
      if (Math.abs(dx) <= Math.abs(dy)) {
        dragRef.current = null;
        return;
      }
      d.locked = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* 합성 이벤트 등 pointerId 를 캡처할 수 없는 환경은 무시 */
      }
      setDragging(true);
      onSwipeStart(track.id);
    }
    const tw = readTrayWidth();
    const next = clampOffset(d.base + dx, tw);
    if (surfaceRef.current) surfaceRef.current.style.transform = `translateX(${next}px)`;
  };

  const endDrag = (e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean): void => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (!d.locked) return; // 탭 · 세로 스크롤: 클릭을 그대로 통과시킨다
    justDraggedRef.current = true;
    setDragging(false);
    const tw = readTrayWidth();
    const dx = e.clientX - d.startX;
    const offset = clampOffset(d.base + dx, tw);
    const elapsed = performance.now() - d.startedAt;
    let next = open;
    if (!cancelled) {
      if (elapsed < FLICK_MS && Math.abs(dx) >= FLICK_PX) next = dx < 0;
      else if (offset <= -tw * OPEN_RATIO) next = true;
      else if (offset >= -tw * (1 - OPEN_RATIO)) next = false;
    }
    if (next === open) {
      // 같은 상태로 스냅 — 트랜지션이 살아난 다음 프레임에 인라인 transform 을 비운다
      window.requestAnimationFrame(() => {
        if (surfaceRef.current) surfaceRef.current.style.transform = '';
      });
    } else {
      onOpenChange(next, track.id);
    }
  };

  const handleRowClick = (): void => {
    if (justDraggedRef.current) {
      justDraggedRef.current = false;
      return;
    }
    if (anyOpen) {
      // 열린 트레이가 있으면 행 탭은 곡을 선택하지 않고 트레이만 닫는다
      onCloseAll();
      return;
    }
    onSelect(index);
  };

  const handleLyricsClick = (): void => {
    onOpenChange(false, track.id);
    onRequestLyrics(track);
  };

  return (
    <li className="track-item" data-testid={`track-item-${index}`} data-mine={mine ? 'true' : 'false'} data-admin={admin ? 'true' : 'false'}>
      <div
        ref={swipeRef}
        className={`track-swipe${open ? ' is-open' : ''}${dragging ? ' is-dragging' : ''}`}
        data-testid={`track-swipe-${index}`}
        data-open={open ? 'true' : 'false'}
        data-admin={admin ? 'true' : 'false'}
        data-can-manage={canManage ? 'true' : 'false'}
      >
        <div
          ref={surfaceRef}
          className="track-swipe-surface"
          data-testid={`track-swipe-surface-${index}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => endDrag(e, false)}
          onPointerCancel={(e) => endDrag(e, true)}
          onDragStart={(e) => e.preventDefault()}
        >
          <button
            type="button"
            className={`track-row${active ? ' is-active' : ''}`}
            data-testid={`track-row-${index}`}
            data-active={active ? 'true' : 'false'}
            aria-current={active ? 'true' : undefined}
            onClick={handleRowClick}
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
          <button
            type="button"
            className="track-more-btn"
            data-testid={`track-more-${index}`}
            aria-label={t('trackMoreAria', { title: track.title })}
            aria-expanded={open}
            aria-controls={trayId}
            disabled={canManage && busy}
            onClick={() => onOpenChange(!open, track.id)}
          >
            <Icon name="more" size={20} />
          </button>
        </div>
        <div
          id={trayId}
          className={`track-swipe-actions${canManage ? '' : ' track-swipe-actions-lyrics'}`}
          role="group"
          aria-label={canManage ? t('swipeActionsAria') : t('lyricsModalAria')}
          aria-hidden={open ? undefined : true}
          data-testid={canManage ? (admin ? `track-admin-actions-${index}` : `track-own-actions-${index}`) : `track-lyrics-actions-${index}`}
          data-admin={admin ? 'true' : 'false'}
        >
          <button
            type="button"
            className="swipe-action swipe-action-lyrics"
            data-testid={`track-lyrics-${index}`}
            aria-label={t('lyricsViewAria', { title: track.title })}
            tabIndex={open ? 0 : -1}
            onClick={handleLyricsClick}
          >
            <span>{t('lyricsAction')}</span>
          </button>
          {canManage && (
            <>
              <button
                type="button"
                className="swipe-action swipe-action-vis"
                data-testid={`track-vis-toggle-${index}`}
                data-next={vis === 'private' ? 'public' : 'private'}
                aria-label={vis === 'private' ? t('visToggleToPublic') : t('visToggleToPrivate')}
                disabled={busy}
                tabIndex={open ? 0 : -1}
                onClick={() => onToggleVisibility(track)}
              >
                {vis === 'private' ? t('visibilityPublic') : t('visibilityPrivate')}
              </button>
              <button
                type="button"
                className="swipe-action swipe-action-edit"
                data-testid={`track-edit-${index}`}
                aria-label={t('trackEditAction')}
                disabled={busy}
                tabIndex={open ? 0 : -1}
                onClick={() => {
                  onOpenChange(false, track.id);
                  onRequestEdit(track);
                }}
              >
                <span>{t('trackEditAction')}</span>
              </button>
              {admin ? (
                <button
                  type="button"
                  className="swipe-action swipe-action-delete swipe-action-admin-delete"
                  data-testid={`track-admin-delete-${index}`}
                  aria-label={t('adminDeleteAction')}
                  disabled={busy}
                  tabIndex={open ? 0 : -1}
                  onClick={() => {
                    onOpenChange(false, track.id);
                    onRequestDelete(track);
                  }}
                >
                  <Icon name="trash" size={15} />
                  <span>{t('adminDeleteAction')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="swipe-action swipe-action-delete"
                  data-testid={`track-delete-${index}`}
                  disabled={busy}
                  tabIndex={open ? 0 : -1}
                  onClick={() => {
                    onOpenChange(false, track.id);
                    onRequestDelete(track);
                  }}
                >
                  <Icon name="trash" size={15} />
                  <span>{t('trackDelete')}</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </li>
  );
}
