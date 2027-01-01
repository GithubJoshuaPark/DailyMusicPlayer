/**
 * EditTrackSheet — 곡 정보 수정 시트 (PR #23 · HQ `updateTrackMeta`)
 *
 *  · 대상: 작성자 본인 곡 또는 관리자(타인 곡) — `App` 이 `isMine || isAdmin` 인 Firestore 곡만 연다.
 *  · 프리필 5필드: 제목(필수 1~120자) · 아티스트/출처(≤80자) · 성구 참조(DBT60 verse-index 자동완성 + 부드러운 오타 경고) ·
 *    팩(정본 4팩 빠른 칩) · 메모(≤2,000자).
 *  · 관리자가 타인 곡을 수정하면 `ADMIN` 배지와 안내 문구를 보여 준다.
 *  · 저장: `updateTrackMeta(track, { title, artist, verseRef, pack, memo, verseKey })` → HQ 서버가 권한 검증 · `verseKey` 재파생 ·
 *    `revision` 원자 증가 후 `{ revision, title, artist, verseRef, verseKey, pack, memo }` 반환 → `onSaved`.
 *  · 저장 중에는 입력·버튼 비활성화. 성공 토스트 / 실패 오류 토스트 (실패 시 목록·스냅샷 기존 값 유지).
 */

import { useEffect, useMemo, useState } from 'react';
import type { Track, UiLang } from '../types/dmp';
import type { Translate } from '../hooks/useI18n';
import {
  TRACK_ARTIST_MAX,
  TRACK_MEMO_MAX,
  TRACK_PACK_MAX,
  TRACK_TITLE_MAX,
  TRACK_VERSE_REF_MAX,
  TrackError,
  updateTrackMeta,
  validateTrackMetaPatch,
  type TrackMetaUpdateResult,
} from '../lib/trackStore';
import { parseVerseRef } from '../lib/verseRefParser';
import {
  findVerseInIndex,
  loadVerseIndex,
  readCachedVerseIndex,
  searchVerses,
  verseDisplayReference,
  type VerseIndex,
  type VerseIndexVerse,
} from '../lib/verseIndexClient';
import { BottomSheet } from './BottomSheet';
import { Icon } from './Icons';

interface EditTrackSheetProps {
  open: boolean;
  onClose: () => void;
  t: Translate;
  lang: UiLang;
  /** 수정 대상 곡 (닫힘 상태에서는 null 일 수 있다) */
  track: Track | null;
  /** 관리자가 타인 곡을 수정하는 경우 true — `ADMIN` 배지 표시 */
  adminMode: boolean;
  onSaved: (track: Track, result: TrackMetaUpdateResult) => void;
  onToast: (text: string, tone?: 'info' | 'success' | 'warn' | 'error') => void;
}

export function EditTrackSheet({ open, onClose, t, lang, track, adminMode, onSaved, onToast }: EditTrackSheetProps) {
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [verseRef, setVerseRef] = useState('');
  const [pack, setPack] = useState('');
  const [memo, setMemo] = useState('');
  /** 정본 verse-index(자동완성 · 팩 빠른 선택 · 오타 경고). 없으면 null 로 조용히 폴백 */
  const [verseIndex, setVerseIndex] = useState<VerseIndex | null>(null);
  /** 자동완성 후보를 탭해 고른 정본 표준 키(직접 수정하면 해제) */
  const [selectedVerseKey, setSelectedVerseKey] = useState<string | null>(null);
  const [verseSuggestOpen, setVerseSuggestOpen] = useState(false);
  const [errorKey, setErrorKey] = useState('');
  const [busy, setBusy] = useState(false);

  const trackId = track?.id ?? '';

  /* 열릴 때마다 현재 곡 값으로 프리필 (닫힘 시 입력 상태 초기화) */
  useEffect(() => {
    if (!open) {
      setVerseSuggestOpen(false);
      return;
    }
    setTitle(track?.title ?? '');
    setArtist(track?.artist ?? '');
    setVerseRef(track?.verseRef ?? '');
    setPack(track?.pack ?? '');
    setMemo(track?.memo ?? '');
    setSelectedVerseKey(track?.verseKey ?? null);
    setVerseSuggestOpen(false);
    setErrorKey('');
    setBusy(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, trackId]);

  /* 시트가 열리면 정본 verse-index 로드 — 캐시가 있으면 즉시 보여 주고, 404/오프라인/실패는 조용히 무시 */
  useEffect(() => {
    if (!open || !track) return undefined;
    let alive = true;
    const cached = readCachedVerseIndex();
    if (cached) setVerseIndex(cached);
    void loadVerseIndex().then((idx) => {
      if (alive && idx) setVerseIndex(idx);
    });
    return () => {
      alive = false;
    };
  }, [open, track]);

  const handleClose = (): void => {
    if (busy) return;
    onClose();
  };

  const titleLen = title.trim().length;
  const memoLen = memo.length;
  const verseKeyPreview = selectedVerseKey ?? (verseRef.trim() ? parseVerseRef(verseRef).verseKey : null);

  const verseSuggestions = useMemo(() => {
    if (!verseIndex || !verseSuggestOpen) return [];
    const q = verseRef.trim();
    if (!q) return [];
    return searchVerses(verseIndex, q, 6);
  }, [verseIndex, verseRef, verseSuggestOpen]);

  const verseWarning = Boolean(
    verseIndex && verseRef.trim() && !findVerseInIndex(verseIndex, { verseRef, verseKey: selectedVerseKey ?? undefined })
  );

  /** 추천 후보 탭: verseRef · 표준 키(verseKey) · packCode 한 번에 입력 */
  const selectVerseSuggestion = (verse: VerseIndexVerse): void => {
    setVerseRef(verseDisplayReference(verse, lang));
    setSelectedVerseKey(verse.verseKey);
    if (verse.packCode) setPack(verse.packCode);
    setVerseSuggestOpen(false);
    setErrorKey('');
  };

  const handleSubmit = async (): Promise<void> => {
    if (busy || !track || !track.docId) return;
    /* P1-③ — 자동완성으로 고른 표준 키(selectedVerseKey)를 업로드와 동일하게 편집 payload 에도 포함한다.
       verseRef 를 직접 수정하면 onChange 가 selectedVerseKey 를 null 로 해제하므로 undefined 가 되어
       서버가 verseRef 로 재파생한다(기존 클리어 로직 유지). */
    const patch = { title, artist, verseRef, pack, memo, verseKey: selectedVerseKey ?? undefined };
    const invalid = validateTrackMetaPatch(patch);
    if (invalid) {
      setErrorKey(invalid);
      onToast(t(invalid), 'error');
      return;
    }
    setErrorKey('');
    setBusy(true);
    try {
      const res = await updateTrackMeta(track, patch);
      setBusy(false);
      onSaved(track, res);
      onToast(t(adminMode ? 'editAdminSavedToast' : 'editSavedToast'), 'success');
    } catch (e) {
      const key = e instanceof TrackError ? e.i18nKey : 'editErrGeneric';
      setErrorKey(key);
      onToast(t(key), 'error');
      setBusy(false);
    }
  };

  return (
    <BottomSheet open={open} onClose={handleClose} testId="edit-sheet">
      <div className="sheet-tabs-row">
        <h2 className="sheet-title" data-testid="edit-title-heading">
          {t('editSheetTitle')}
        </h2>
        <button type="button" className="icon-btn subtle" data-testid="edit-close" aria-label={t('sheetClose')} disabled={busy} onClick={handleClose}>
          <Icon name="close" size={18} />
        </button>
      </div>

      <div className="upload-body" aria-busy={busy} data-admin={adminMode ? 'true' : 'false'}>
        {adminMode && (
          <span className="confirm-admin-badge edit-admin-badge" data-testid="edit-admin-badge">
            {t('adminBadge')}
          </span>
        )}
        <p className="upload-sub" data-testid="edit-subtitle">
          {adminMode ? t('editAdminNote') : t('editSheetSubtitle')}
        </p>

        <div className="upload-field">
          <label className="upload-label" htmlFor="edit-title-input">
            {t('uploadFieldTitle')}
            <span className="upload-counter" data-fs-lock data-limit={titleLen > TRACK_TITLE_MAX ? 'true' : 'false'}>
              {titleLen}/{TRACK_TITLE_MAX}
            </span>
          </label>
          <input
            id="edit-title-input"
            className="auth-input upload-input"
            data-testid="edit-title"
            type="text"
            value={title}
            placeholder={t('uploadTitlePlaceholder')}
            autoComplete="off"
            maxLength={TRACK_TITLE_MAX}
            disabled={busy}
            aria-invalid={titleLen > TRACK_TITLE_MAX}
            onChange={(e) => {
              setTitle(e.target.value);
              setErrorKey('');
            }}
          />
        </div>

        <div className="upload-field">
          <label className="upload-label" htmlFor="edit-artist-input">
            {t('uploadFieldArtist')}
          </label>
          <input
            id="edit-artist-input"
            className="auth-input upload-input"
            data-testid="edit-artist"
            type="text"
            value={artist}
            placeholder={t('uploadArtistPlaceholder')}
            autoComplete="off"
            maxLength={TRACK_ARTIST_MAX}
            disabled={busy}
            aria-invalid={artist.trim().length > TRACK_ARTIST_MAX}
            onChange={(e) => {
              setArtist(e.target.value);
              setErrorKey('');
            }}
          />
        </div>

        {/* 성구 참조 — 정본 verse-index 자동완성(최대 6건) · 부드러운 오타 경고(저장 차단 없음) */}
        <div
          className="upload-field"
          onBlur={(e) => {
            const next = e.relatedTarget as Node | null;
            if (!e.currentTarget.contains(next)) setVerseSuggestOpen(false);
          }}
        >
          <label className="upload-label" htmlFor="edit-verse-ref-input">
            {t('uploadFieldVerseRef')}
          </label>
          <input
            id="edit-verse-ref-input"
            className="auth-input upload-input"
            data-testid="edit-verse-ref"
            type="text"
            value={verseRef}
            placeholder={t('uploadVerseRefPlaceholder')}
            autoComplete="off"
            maxLength={TRACK_VERSE_REF_MAX}
            disabled={busy}
            aria-autocomplete="list"
            aria-controls="edit-verse-suggestions"
            aria-expanded={verseSuggestions.length > 0}
            onFocus={() => {
              if (verseIndex && verseRef.trim()) setVerseSuggestOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setVerseSuggestOpen(false);
            }}
            onChange={(e) => {
              const v = e.target.value;
              setSelectedVerseKey(null);
              setVerseRef(v);
              setVerseSuggestOpen(Boolean(v.trim()));
              setErrorKey('');
            }}
          />
          {verseSuggestions.length > 0 && (
            <ul
              className="upload-verse-suggestions"
              id="edit-verse-suggestions"
              data-testid="edit-verse-suggestions"
              role="listbox"
              aria-label={t('uploadVerseSuggestAria')}
            >
              {verseSuggestions.map((v, i) => (
                <li key={`${v.id}-${i}`} role="presentation">
                  <button
                    type="button"
                    role="option"
                    aria-selected={false}
                    className="upload-verse-suggestion"
                    data-testid={`edit-verse-suggestion-${i}`}
                    data-verse-key={v.verseKey}
                    data-pack-code={v.packCode}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => selectVerseSuggestion(v)}
                  >
                    <span className="upload-verse-suggestion-main">{v.reference}</span>
                    <span className="upload-verse-suggestion-sub">{v.englishReference}</span>
                    <span className="upload-verse-suggestion-meta">
                      {v.verseKey}
                      {v.packCode ? ` · ${v.packCode}` : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <span className="upload-hint" data-testid="edit-verse-ref-hint">
            {t('editVerseRefHint')}
          </span>
          {verseKeyPreview && (
            <span className="upload-verse-key" data-testid="edit-verse-key" data-key={verseKeyPreview}>
              {t('uploadVerseKeyLabel', { key: verseKeyPreview })}
            </span>
          )}
          {verseWarning && (
            <span className="upload-verse-warning" role="status" data-testid="edit-verse-warning">
              {t('editVerseNotInIndex')}
            </span>
          )}
        </div>

        <div className="upload-field">
          <label className="upload-label" htmlFor="edit-pack-input">
            {t('uploadFieldPack')}
          </label>
          <input
            id="edit-pack-input"
            className="auth-input upload-input"
            data-testid="edit-pack"
            type="text"
            value={pack}
            placeholder={t('uploadPackPlaceholder')}
            autoComplete="off"
            list={verseIndex && verseIndex.packs.length ? 'edit-pack-datalist' : undefined}
            maxLength={TRACK_PACK_MAX}
            disabled={busy}
            onChange={(e) => {
              setPack(e.target.value);
              setErrorKey('');
            }}
          />
          {verseIndex && verseIndex.packs.length > 0 && (
            <datalist id="edit-pack-datalist">
              {verseIndex.packs.map((p) => (
                <option key={p.id} value={p.compactId} label={p.title} />
              ))}
            </datalist>
          )}
          {verseIndex && verseIndex.packs.length > 0 && (
            <div className="upload-pack-chips" data-testid="edit-pack-chips" role="group" aria-label={t('uploadPackQuickLabel')}>
              {verseIndex.packs.map((p) => {
                const active = pack === p.compactId || (Boolean(p.compactId) && pack.startsWith(`${p.compactId}-`));
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`upload-pack-chip${active ? ' is-active' : ''}`}
                    data-testid={`edit-pack-chip-${p.compactId}`}
                    data-pack={p.compactId}
                    aria-pressed={active}
                    disabled={busy}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setPack(p.compactId);
                      setErrorKey('');
                    }}
                  >
                    <span className="upload-pack-chip-title">{p.title}</span>
                    <span className="upload-pack-chip-count">{p.count}</span>
                  </button>
                );
              })}
            </div>
          )}
          <span className="upload-hint" data-testid="edit-pack-hint">
            {t('editPackHint')}
          </span>
        </div>

        <div className="upload-field">
          <label className="upload-label" htmlFor="edit-memo-input">
            {t('uploadFieldMemo')}
            <span className="upload-counter" data-fs-lock data-limit={memoLen > TRACK_MEMO_MAX ? 'true' : 'false'}>
              {memoLen}/{TRACK_MEMO_MAX}
            </span>
          </label>
          <textarea
            id="edit-memo-input"
            className="memo-input upload-textarea"
            data-testid="edit-memo"
            value={memo}
            rows={3}
            placeholder={t('uploadMemoPlaceholder')}
            disabled={busy}
            aria-invalid={memoLen > TRACK_MEMO_MAX}
            onChange={(e) => {
              setMemo(e.target.value);
              setErrorKey('');
            }}
          />
        </div>

        {errorKey && (
          <p className="upload-error" role="alert" data-testid="edit-error" data-key={errorKey}>
            {t(errorKey)}
          </p>
        )}

        <button type="button" className="auth-btn primary upload-submit" data-testid="edit-submit" disabled={busy} onClick={() => void handleSubmit()}>
          {busy ? t('editSaving') : t('editSave')}
        </button>
      </div>
    </BottomSheet>
  );
}

export default EditTrackSheet;
