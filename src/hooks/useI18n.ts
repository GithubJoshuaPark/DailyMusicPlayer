import { useCallback, useEffect, useMemo, useState } from 'react';
import builtinJson from '../../data/daily-music-player_i18n.json';
import type { I18nPayload, UiLang } from '../types/dmp';

/**
 * UI 다국어 훅 — 정본 `data/daily-music-player_i18n.json` (ko/en/ja)
 *
 *  1) 빌드 번들 사본(builtin)으로 첫 렌더를 즉시 그린다(깜빡임 0)
 *  2) 기기 localStorage 캐시 `dmp_i18n_v1` 이 번들보다 새 버전이면 그걸 먼저 쓴다
 *  3) 백그라운드에서 `${BASE_URL}data/daily-music-player_i18n.json` 을 다시 받아 버전이 다르면 교체·캐시
 *  4) 실패(오프라인 등)는 조용히 무시 — 콘솔 에러 없음
 */

export const I18N_PROJECT_ID = 'daily-music-player';
export const I18N_STATIC_URL = `${import.meta.env.BASE_URL}data/daily-music-player_i18n.json`;
export const I18N_CACHE_KEY = 'dmp_i18n_v1';
export const LANG_STORAGE_KEY = 'daily-music-player:lang';
export const SUPPORTED_LANGS: UiLang[] = ['ko', 'en', 'ja'];

function normalize(raw: unknown): I18nPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Partial<I18nPayload>;
  if (!o.strings || typeof o.strings !== 'object') return null;
  const strings = o.strings as Record<string, Record<string, string>>;
  const langs = Object.keys(strings);
  if (!langs.length) return null;
  return {
    projectId: typeof o.projectId === 'string' ? o.projectId : I18N_PROJECT_ID,
    version: Number(o.version) || 0,
    updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : '',
    defaultLang: typeof o.defaultLang === 'string' ? o.defaultLang : 'ko',
    langs: Array.isArray(o.langs) && o.langs.length ? o.langs : langs,
    strings,
  };
}

const BUILTIN: I18nPayload = normalize(builtinJson) ?? {
  projectId: I18N_PROJECT_ID,
  version: 0,
  updatedAt: '',
  defaultLang: 'ko',
  langs: ['ko'],
  strings: { ko: {} },
};

function readCached(): I18nPayload | null {
  try {
    const raw = localStorage.getItem(I18N_CACHE_KEY);
    if (!raw) return null;
    const p = normalize(JSON.parse(raw));
    if (p && p.version >= BUILTIN.version) return p;
  } catch {
    /* ignore */
  }
  return null;
}

function writeCached(p: I18nPayload): void {
  try {
    localStorage.setItem(I18N_CACHE_KEY, JSON.stringify(p));
  } catch {
    /* 저장소 사용 불가 → 이번 세션만 */
  }
}

function initialLang(): UiLang {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === 'ko' || saved === 'en' || saved === 'ja') return saved;
    const nav = (navigator.language || 'ko').toLowerCase();
    if (nav.startsWith('ja')) return 'ja';
    if (nav.startsWith('en')) return 'en';
  } catch {
    /* ignore */
  }
  return 'ko';
}

export type Translate = (key: string, vars?: Record<string, unknown>) => string;

export interface UseI18nResult {
  lang: UiLang;
  langs: UiLang[];
  version: number;
  t: Translate;
  setLang: (next: UiLang) => void;
}

export function useI18n(): UseI18nResult {
  const [data, setData] = useState<I18nPayload>(() => readCached() ?? BUILTIN);
  const [lang, setLangState] = useState<UiLang>(initialLang);

  useEffect(() => {
    let alive = true;
    const load = async (): Promise<void> => {
      try {
        const res = await fetch(I18N_STATIC_URL, { cache: 'no-store' });
        if (!res.ok) return;
        const parsed = normalize(await res.json());
        if (!alive || !parsed) return;
        setData((prev) => {
          if (parsed.version < prev.version) return prev;
          writeCached(parsed);
          return parsed;
        });
      } catch {
        /* 오프라인 · 정적 JSON 없음 → 번들 사본 유지 */
      }
    };
    void load();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    try {
      document.documentElement.setAttribute('lang', lang);
    } catch {
      /* ignore */
    }
  }, [lang]);

  const setLang = useCallback((next: UiLang) => {
    if (next !== 'ko' && next !== 'en' && next !== 'ja') return;
    setLangState(next);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {
      /* ignore */
    }
  }, []);

  const t = useCallback<Translate>(
    (key, vars) => {
      const pack = data.strings[lang] ?? data.strings[data.defaultLang] ?? data.strings.ko ?? {};
      const fb = data.strings[data.defaultLang] ?? data.strings.ko ?? {};
      let s = pack[key] ?? fb[key] ?? key;
      if (vars) {
        for (const k of Object.keys(vars)) {
          s = s.split(`{${k}}`).join(String(vars[k]));
        }
      }
      return s;
    },
    [data, lang]
  );

  const langs = useMemo(
    () => (data.langs.filter((l): l is UiLang => l === 'ko' || l === 'en' || l === 'ja').length ? data.langs.filter((l): l is UiLang => l === 'ko' || l === 'en' || l === 'ja') : SUPPORTED_LANGS),
    [data.langs]
  );

  return { lang, langs, version: data.version, t, setLang };
}
