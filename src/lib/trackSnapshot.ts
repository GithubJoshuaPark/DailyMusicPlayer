/**
 * trackSnapshot — 《Daily Music Player》 PR #14 비행기 모드 오프라인 메타 스냅샷 (`dmp_tracks_meta_v1`)
 *
 *  · 목적: Firestore `tracks` 조회가 성공(status === 'ok')하면 공개(`visibility === 'public'`) 곡의 경량 메타를
 *          localStorage 에 저장해 두고, 오프라인(비행기 모드 · Firestore 실패/타임아웃)으로 재실행했을 때
 *          로컬 샘플 대신 마지막으로 본 공개 플레이리스트를 복원한다.
 *  · 프라이버시: 비공개(private) 곡은 저장하지 않는다(공용 기기 로그아웃 후 잔류 방지) — 복원 시에도 다시 거른다.
 *  · 안전: 파싱 실패 · 손상된 항목 · 용량 초과(QuotaExceededError)는 모두 조용히 무시(앱 중단 금지 · 콘솔 에러 0).
 *  · P1-⑧(a): 스키마 버전 가드 — `v !== TRACKS_META_SNAPSHOT_VERSION`(미래/구버전/비정수) 스냅샷은 `null` 로 차단한다.
 *  · 캐시: 오프라인 복원 직전 IndexedDB `dmp_media_cache_v1` 에 이미 받아 둔 오디오/자켓/가사 blob 을
 *          메모리 Object URL 맵으로 올려(네트워크 요청 0회) 캐시된 곡을 그대로 재생할 수 있게 한다.
 */

import type { Track, TrackStoragePaths } from '../types/dmp';
import { getCachedLrcText, getCachedMediaUrl, mediaCacheKey } from './mediaCache';

export const TRACKS_META_SNAPSHOT_KEY = 'dmp_tracks_meta_v1';
export const TRACKS_META_SNAPSHOT_VERSION = 1;

export interface TracksMetaSnapshot {
  v: number;
  savedAt: number;
  tracks: Track[];
}

/** Track → 스냅샷에 저장할 경량 메타(공개 곡 전용 · 필수 필드 + 선택 필드가 있을 때만) */
function toMeta(track: Track): Track {
  const meta: Track = {
    id: track.id,
    title: track.title,
    artist: track.artist,
    audioSrc: track.audioSrc,
    jacketSrc: track.jacketSrc,
    source: 'firestore',
    visibility: 'public',
    mediaType: track.mediaType === 'video' ? 'video' : 'audio',
  };
  if (track.docId) meta.docId = track.docId;
  if (track.album) meta.album = track.album;
  if (track.videoSrc) meta.videoSrc = track.videoSrc;
  if (track.lrcText) meta.lrcText = track.lrcText;
  if (track.lrcUrl) meta.lrcUrl = track.lrcUrl;
  if (typeof track.hasLyrics === 'boolean') meta.hasLyrics = track.hasLyrics;
  if (typeof track.durationSec === 'number' && Number.isFinite(track.durationSec)) meta.durationSec = track.durationSec;
  if (typeof track.createdAt === 'number' && Number.isFinite(track.createdAt)) meta.createdAt = track.createdAt;
  if (track.authorUid) meta.authorUid = track.authorUid;
  if (track.memo) meta.memo = track.memo;
  if (typeof track.isDark === 'boolean') meta.isDark = track.isDark;
  /* PR #15 — 성구 메타(선택)도 오프라인 스냅샷에 함께 저장 */
  if (track.verseKey) meta.verseKey = track.verseKey;
  if (track.verseRef) meta.verseRef = track.verseRef;
  if (track.pack) meta.pack = track.pack;
  if (track.originalFileName) meta.originalFileName = track.originalFileName;
  if (track.storagePaths) meta.storagePaths = { ...track.storagePaths };
  /* PR #23 — 곡별 revision · updatedAt 도 오프라인 스냅샷에 함께 저장 */
  if (typeof track.revision === 'number' && Number.isInteger(track.revision) && track.revision >= 1) meta.revision = track.revision;
  if (typeof track.updatedAt === 'number' && Number.isFinite(track.updatedAt)) meta.updatedAt = track.updatedAt;
  return meta;
}

/**
 * 공개 곡만 추려 스냅샷 저장.
 *  - `visibility === 'public'` 인 Firestore 곡만 담는다(비공개 곡은 절대 저장하지 않는다).
 *  - 파싱 실패 · 용량 초과(`QuotaExceededError`) · localStorage 불가는 조용히 무시하고 false.
 */
export function saveTracksMetaSnapshot(tracks: Track[]): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    const publicTracks = (Array.isArray(tracks) ? tracks : [])
      .filter((tr) => !!tr && tr.source === 'firestore' && tr.visibility === 'public' && typeof tr.id === 'string' && !!tr.id)
      .map(toMeta);
    const payload: TracksMetaSnapshot = {
      v: TRACKS_META_SNAPSHOT_VERSION,
      savedAt: Date.now(),
      tracks: publicTracks,
    };
    localStorage.setItem(TRACKS_META_SNAPSHOT_KEY, JSON.stringify(payload));
    return true;
  } catch {
    /* QuotaExceededError · SecurityError 등 — 앱을 멈추지 않는다 */
    return false;
  }
}

/** 손상되거나 비공개로 바뀐 항목을 걸러낸다 — 공개 Firestore 곡만 복원 */
function sanitize(raw: unknown): Track | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const id = typeof o.id === 'string' ? o.id : '';
  const title = typeof o.title === 'string' ? o.title : '';
  const audioSrc = typeof o.audioSrc === 'string' ? o.audioSrc : '';
  if (!id || !title || !audioSrc) return null;
  // 프라이버시 — 비공개 곡은 스냅샷에 섞여 있어도 절대 복원하지 않는다
  if (o.visibility !== 'public') return null;
  const tr: Track = {
    id,
    title,
    artist: typeof o.artist === 'string' ? o.artist : '',
    audioSrc,
    jacketSrc: typeof o.jacketSrc === 'string' ? o.jacketSrc : '',
    source: 'firestore',
    visibility: 'public',
    mediaType: o.mediaType === 'video' ? 'video' : 'audio',
  };
  if (typeof o.docId === 'string' && o.docId) tr.docId = o.docId;
  if (typeof o.album === 'string' && o.album) tr.album = o.album;
  if (typeof o.videoSrc === 'string' && o.videoSrc) tr.videoSrc = o.videoSrc;
  if (typeof o.lrcText === 'string' && o.lrcText) tr.lrcText = o.lrcText;
  if (typeof o.lrcUrl === 'string' && o.lrcUrl) tr.lrcUrl = o.lrcUrl;
  if (typeof o.hasLyrics === 'boolean') tr.hasLyrics = o.hasLyrics;
  if (typeof o.durationSec === 'number' && Number.isFinite(o.durationSec)) tr.durationSec = o.durationSec;
  if (typeof o.createdAt === 'number' && Number.isFinite(o.createdAt)) tr.createdAt = o.createdAt;
  if (typeof o.authorUid === 'string' && o.authorUid) tr.authorUid = o.authorUid;
  if (typeof o.memo === 'string' && o.memo) tr.memo = o.memo;
  if (typeof o.isDark === 'boolean') tr.isDark = o.isDark;
  if (typeof o.verseKey === 'string' && o.verseKey) tr.verseKey = o.verseKey;
  if (typeof o.verseRef === 'string' && o.verseRef) tr.verseRef = o.verseRef;
  if (typeof o.pack === 'string' && o.pack) tr.pack = o.pack;
  if (typeof o.originalFileName === 'string' && o.originalFileName) tr.originalFileName = o.originalFileName;
  if (o.storagePaths && typeof o.storagePaths === 'object') {
    const sp = o.storagePaths as Record<string, unknown>;
    const out: TrackStoragePaths = {};
    if (typeof sp.media === 'string' && sp.media) out.media = sp.media;
    if (typeof sp.jacket === 'string' && sp.jacket) out.jacket = sp.jacket;
    if (typeof sp.lrc === 'string' && sp.lrc) out.lrc = sp.lrc;
    if (out.media || out.jacket || out.lrc) tr.storagePaths = out;
  }
  if (typeof o.revision === 'number' && Number.isInteger(o.revision) && o.revision >= 1) tr.revision = o.revision;
  if (typeof o.updatedAt === 'number' && Number.isFinite(o.updatedAt)) tr.updatedAt = o.updatedAt;
  return tr;
}

/**
 * 스냅샷 복원 — 없음 · 파싱 실패 · 손상 항목은 조용히 제외한다(공개 곡만 · 중복 id 제거).
 *  · P1-⑧(a) 스키마 버전 가드: `parsed.v` 가 현재 `TRACKS_META_SNAPSHOT_VERSION` 과 정확히 일치(정수)할 때만 복원한다.
 *    미래 버전 · 미지원 구버전(버전 없는 레거시 배열 포함) · 비정수 `v` 는 `null` 로 차단해
 *    깨진/구버전 스냅샷으로 인한 목록 드리프트를 막는다(기존 유효 스냅샷 복원은 그대로).
 *  · 예외를 밖으로 내보내지 않는다(파싱 실패 → 빈 배열, 버전 불일치 → null).
 */
export function loadTracksMetaSnapshot(): Track[] | null {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(TRACKS_META_SNAPSHOT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const version = (parsed as { v?: unknown }).v;
    if (typeof version !== 'number' || !Number.isInteger(version) || version !== TRACKS_META_SNAPSHOT_VERSION) {
      return null;
    }
    const maybe = (parsed as { tracks?: unknown }).tracks;
    const list: unknown[] = Array.isArray(maybe) ? maybe : [];
    const out: Track[] = [];
    const seen = new Set<string>();
    for (const item of list) {
      const tr = sanitize(item);
      if (!tr || seen.has(tr.id)) continue;
      seen.add(tr.id);
      out.push(tr);
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * 오프라인 복원 직전 — IndexedDB `dmp_media_cache_v1` 에 남아 있는 오디오·자켓·가사 캐시를
 * 메모리 Object URL/텍스트 맵으로 올린다(네트워크 요청 0회 — `getCachedMediaUrl` · `getCachedLrcText` 는 캐시 전용 lookup).
 * 캐시에 없는 곡은 조용히 건너뛴다.
 */
export async function hydrateSnapshotMedia(tracks: Track[]): Promise<void> {
  await Promise.all(
    tracks.map(async (tr) => {
      try {
        await Promise.all([
          getCachedMediaUrl(mediaCacheKey(tr, 'audio')),
          getCachedMediaUrl(mediaCacheKey(tr, 'jacket')),
          getCachedLrcText(tr),
        ]);
      } catch {
        /* ignore */
      }
    })
  );
}
