import { useCallback, useEffect, useRef, useState } from 'react';
import type { ThemeMode } from '../types/dmp';

/**
 * 테마 훅 — 저장 키 `daily-music-player:theme` (`light` | `dark`)
 *
 *  · 저장값이 없으면 `prefers-color-scheme` 를 따른다(index.html 첫 페인트 스크립트와 같은 규칙).
 *  · `<html data-theme>` + `meta[name="theme-color"]` 동기화.
 *
 * PR #12 — 곡별 자켓 동적 테마 + 수동 오버라이드 존중:
 *  · `autoMatchJacketTheme` — 저장 키 `daily-music-player:auto-jacket-theme` (기본 ON).
 *  · `applyDynamicTheme(isDark)` — 곡의 자켓 밝기에 맞춰 라이트/다크를 적용한다.
 *      - 자동 전환은 `localStorage` 의 수동 기본 테마(`daily-music-player:theme`)를 덮어쓰지 않는다.
 *      - 수동 토글(헤더 🌙/☀️ · 더보기 테마 버튼)은 **현재 곡에 한해 우선**한다(자동 전환 스킵).
 *  · `enterTrack(trackKey, isDark)` — 곡이 바뀔 때 호출. 새 곡이면 수동 오버라이드를 해제하고
 *      `isDark` 가 boolean 이면 즉시 자동 매칭한다.
 *  · `refreshTrackTheme(isDark)` — 같은 곡의 `play` · `ended`(finished) 시 자동 매칭 재적용(수동 오버라이드 중이면 스킵).
 */

export const THEME_STORAGE_KEY = 'daily-music-player:theme';
export const AUTO_JACKET_THEME_STORAGE_KEY = 'daily-music-player:auto-jacket-theme';
export const THEME_COLOR_LIGHT = '#f7f1e5';
export const THEME_COLOR_DARK = '#0d0f1e';

export type ThemeSource = 'base' | 'manual' | 'auto';

function isThemeMode(v: unknown): v is ThemeMode {
  return v === 'light' || v === 'dark';
}

function systemTheme(): ThemeMode {
  try {
    if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
  } catch {
    /* ignore */
  }
  return 'light';
}

function initialTheme(): ThemeMode {
  try {
    const attr = document.documentElement.getAttribute('data-theme');
    if (isThemeMode(attr)) return attr;
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (isThemeMode(saved)) return saved;
  } catch {
    /* ignore */
  }
  return systemTheme();
}

/** 자켓 테마 자동 전환 설정 — 저장값이 없으면 기본 true(ON) */
function initialAutoMatch(): boolean {
  try {
    const saved = localStorage.getItem(AUTO_JACKET_THEME_STORAGE_KEY);
    if (saved === '0' || saved === 'false' || saved === 'off') return false;
    if (saved === '1' || saved === 'true' || saved === 'on') return true;
  } catch {
    /* ignore */
  }
  return true;
}

export interface UseThemeResult {
  theme: ThemeMode;
  isDark: boolean;
  /** 수동 테마 변경 — 현재 곡에 수동 우선 적용 + 기본 테마 저장 */
  setTheme: (next: ThemeMode) => void;
  /** 헤더 🌙/☀️ · 더보기 테마 버튼 — 수동 토글 */
  toggleTheme: () => void;
  /** 자켓 테마 자동 전환 ON/OFF (기본 ON) */
  autoMatchJacketTheme: boolean;
  /** ON 으로 바꿀 때 현재 곡의 `isDark` 를 넘기면 즉시 자동 매칭한다 */
  setAutoMatchJacketTheme: (on: boolean, currentIsDark?: boolean | null) => void;
  toggleAutoMatchJacketTheme: (currentIsDark?: boolean | null) => void;
  /** 곡 자켓 밝기에 맞춰 동적 적용 — autoMatch OFF · 현재 곡 수동 오버라이드 중이면 무시 */
  applyDynamicTheme: (isDark: boolean) => void;
  /** 곡 전환 알림 — 새 곡이면 수동 오버라이드 해제 후 isDark 자동 적용 */
  enterTrack: (trackKey: string, isDark?: boolean | null) => void;
  /** 같은 곡의 play · finished 시 자동 매칭 재적용 */
  refreshTrackTheme: (isDark?: boolean | null) => void;
  /** 현재 곡이 수동 토글로 오버라이드된 상태인지 */
  hasManualOverride: boolean;
}

export function useTheme(): UseThemeResult {
  const [theme, setThemeState] = useState<ThemeMode>(initialTheme);
  const [autoMatchJacketTheme, setAutoMatchState] = useState<boolean>(initialAutoMatch);
  const [hasManualOverride, setHasManualOverride] = useState(false);

  const themeRef = useRef(theme);
  themeRef.current = theme;
  const autoMatchRef = useRef(autoMatchJacketTheme);
  autoMatchRef.current = autoMatchJacketTheme;
  /** 현재 곡 키 — 수동 오버라이드의 적용 범위 */
  const trackKeyRef = useRef('');
  /** 수동 오버라이드가 걸린 곡 키 (null = 오버라이드 없음) */
  const manualOverrideRef = useRef<string | null>(null);
  const sourceRef = useRef<ThemeSource>('base');

  const apply = useCallback((next: ThemeMode, source: ThemeSource) => {
    sourceRef.current = source;
    try {
      document.documentElement.setAttribute('data-theme', next);
      document.documentElement.setAttribute('data-theme-source', source);
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', next === 'dark' ? THEME_COLOR_DARK : THEME_COLOR_LIGHT);
    } catch {
      /* ignore */
    }
  }, []);

  const applyDynamicTheme = useCallback(
    (jacketIsDark: boolean) => {
      if (!autoMatchRef.current) return;
      const key = trackKeyRef.current;
      if (manualOverrideRef.current !== null && manualOverrideRef.current === key) return;
      const next: ThemeMode = jacketIsDark ? 'dark' : 'light';
      apply(next, 'auto');
      setThemeState(next);
    },
    [apply]
  );

  /** 수동 변경 — 현재 곡에 한해 자동 전환을 멈추고, 기본 테마(localStorage)는 명시적 토글일 때만 저장 */
  const setTheme = useCallback(
    (next: ThemeMode) => {
      const normalized: ThemeMode = next === 'dark' ? 'dark' : 'light';
      apply(normalized, 'manual');
      try {
        localStorage.setItem(THEME_STORAGE_KEY, normalized);
      } catch {
        /* ignore */
      }
      manualOverrideRef.current = trackKeyRef.current || '__manual__';
      setHasManualOverride(true);
      setThemeState(normalized);
    },
    [apply]
  );

  const toggleTheme = useCallback(() => {
    setTheme(themeRef.current === 'dark' ? 'light' : 'dark');
  }, [setTheme]);

  const enterTrack = useCallback(
    (trackKey: string, jacketIsDark?: boolean | null) => {
      if (trackKeyRef.current !== trackKey) {
        trackKeyRef.current = trackKey;
        manualOverrideRef.current = null;
        setHasManualOverride(false);
      }
      if (typeof jacketIsDark === 'boolean') applyDynamicTheme(jacketIsDark);
    },
    [applyDynamicTheme]
  );

  const refreshTrackTheme = useCallback(
    (jacketIsDark?: boolean | null) => {
      if (typeof jacketIsDark === 'boolean') applyDynamicTheme(jacketIsDark);
    },
    [applyDynamicTheme]
  );

  const setAutoMatchJacketTheme = useCallback(
    (on: boolean, currentIsDark?: boolean | null) => {
      const next = !!on;
      autoMatchRef.current = next;
      setAutoMatchState(next);
      try {
        localStorage.setItem(AUTO_JACKET_THEME_STORAGE_KEY, next ? '1' : '0');
      } catch {
        /* ignore */
      }
      if (next) {
        /* 다시 ON — 현재 곡의 수동 오버라이드를 해제하고 즉시 자동 매칭 */
        manualOverrideRef.current = null;
        setHasManualOverride(false);
        if (typeof currentIsDark === 'boolean') applyDynamicTheme(currentIsDark);
      }
    },
    [applyDynamicTheme]
  );

  const toggleAutoMatchJacketTheme = useCallback(
    (currentIsDark?: boolean | null) => {
      setAutoMatchJacketTheme(!autoMatchRef.current, currentIsDark);
    },
    [setAutoMatchJacketTheme]
  );

  useEffect(() => {
    apply(themeRef.current, sourceRef.current);
    // 첫 마운트에만 DOM(meta theme-color · data-theme-source) 동기화
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    theme,
    isDark: theme === 'dark',
    setTheme,
    toggleTheme,
    autoMatchJacketTheme,
    setAutoMatchJacketTheme,
    toggleAutoMatchJacketTheme,
    applyDynamicTheme,
    enterTrack,
    refreshTrackTheme,
    hasManualOverride,
  };
}
