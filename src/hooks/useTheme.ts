import { useCallback, useEffect, useState } from 'react';
import type { ThemeMode } from '../types/dmp';

/**
 * 테마 훅 — 저장 키 `daily-music-player:theme` (`light` | `dark`)
 *  - 저장값이 없으면 `prefers-color-scheme` 를 따른다(index.html 첫 페인트 스크립트와 같은 규칙).
 *  - `<html data-theme>` + `meta[name="theme-color"]` 동기화.
 */

export const THEME_STORAGE_KEY = 'daily-music-player:theme';
export const THEME_COLOR_LIGHT = '#f7f1e5';
export const THEME_COLOR_DARK = '#0d0f1e';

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

export interface UseThemeResult {
  theme: ThemeMode;
  isDark: boolean;
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;
}

export function useTheme(): UseThemeResult {
  const [theme, setThemeState] = useState<ThemeMode>(initialTheme);

  const apply = useCallback((next: ThemeMode) => {
    document.documentElement.setAttribute('data-theme', next);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', next === 'dark' ? THEME_COLOR_DARK : THEME_COLOR_LIGHT);
  }, []);

  const setTheme = useCallback(
    (next: ThemeMode) => {
      const normalized: ThemeMode = next === 'dark' ? 'dark' : 'light';
      apply(normalized);
      try {
        localStorage.setItem(THEME_STORAGE_KEY, normalized);
      } catch {
        /* ignore */
      }
      setThemeState(normalized);
    },
    [apply]
  );

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }, [theme, setTheme]);

  useEffect(() => {
    apply(theme);
  }, [theme, apply]);

  return { theme, isDark: theme === 'dark', setTheme, toggleTheme };
}
