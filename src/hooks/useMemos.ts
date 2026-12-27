import { useCallback, useEffect, useState } from 'react';
import type { Memo } from '../types/dmp';

/**
 * 로컬 미리보기 메모 — Step 1 에서는 이 기기(localStorage `dmp_memos_v1`)에만 저장한다.
 * Step 2 에서 Firestore `tracks/{trackId}/memos` 로 연동할 예정.
 */

export const MEMO_STORAGE_KEY = 'dmp_memos_v1';
export const MEMO_MAX_LENGTH = 500;

type MemoMap = Record<string, Memo[]>;

function readAll(): MemoMap {
  try {
    const raw = localStorage.getItem(MEMO_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as MemoMap;
  } catch {
    return {};
  }
}

function writeAll(map: MemoMap): void {
  try {
    localStorage.setItem(MEMO_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

export interface UseMemosResult {
  memos: Memo[];
  addMemo: (text: string) => Memo | null;
  removeMemo: (id: string) => void;
}

export function useMemos(trackId: string | null): UseMemosResult {
  const [all, setAll] = useState<MemoMap>(() => readAll());

  useEffect(() => {
    setAll(readAll());
  }, [trackId]);

  const addMemo = useCallback(
    (text: string): Memo | null => {
      const trimmed = text.trim();
      if (!trackId || !trimmed) return null;
      const memo: Memo = {
        id: `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        trackId,
        text: trimmed.slice(0, MEMO_MAX_LENGTH),
        createdAt: Date.now(),
      };
      setAll((prev) => {
        const next: MemoMap = { ...prev, [trackId]: [memo, ...(prev[trackId] ?? [])] };
        writeAll(next);
        return next;
      });
      return memo;
    },
    [trackId]
  );

  const removeMemo = useCallback(
    (id: string) => {
      if (!trackId) return;
      setAll((prev) => {
        const list = (prev[trackId] ?? []).filter((m) => m.id !== id);
        const next: MemoMap = { ...prev, [trackId]: list };
        writeAll(next);
        return next;
      });
    },
    [trackId]
  );

  return {
    memos: trackId ? (all[trackId] ?? []) : [],
    addMemo,
    removeMemo,
  };
}
