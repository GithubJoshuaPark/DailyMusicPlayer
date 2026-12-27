import { useCallback, useLayoutEffect, useState } from 'react';
import type { Translate } from './useI18n';

/**
 * FontSelect — 글씨체 선택 훅 (형제 프로젝트 Daily Express · 세 줄 일기와 같은 규칙)
 *
 *  - localStorage 키 `daily-music-player:font-v1` · 기본 글씨체 `gaegu`(개구쟁이 — 손글씨)
 *  - CSS 변수 `--app-font`(font-family) · `--font-scale`(scale)
 *  - 손글씨체 6종이면 `<html data-handwriting="1">` 로 앱 전체 기본 Bold(700) + 합성 굵게
 *  - `system`(기본 정자체)이면 속성 제거 — 원래 400/600/700/800 위계
 */

export const FONT_SELECT_STORAGE_KEY = 'daily-music-player:font-v1';
export const FONT_SELECT_DEFAULT_ID = 'gaegu';
export const FONT_SELECT_CSS_VAR = '--app-font';
export const FONT_SELECT_SCALE_VAR = '--font-scale';
export const FONT_SELECT_HANDWRITING_ATTR = 'data-handwriting';
export const FONT_SELECT_HANDWRITING_IDS = ['gaegu', 'hi-melody', 'gamja', 'nanum-pen', 'ryuryu', 'kyobo2022'] as const;
export const FONT_SELECT_GOOGLE_FONTS_URL =
  'https://fonts.googleapis.com/css2?family=Gaegu:wght@400;700&family=Gamja+Flower&family=Hi+Melody&family=Nanum+Pen+Script&display=swap';

export interface FontOption {
  id: string;
  name: string;
  desc: string;
  nameKey: string;
  descKey: string;
  family: string;
  previewFamily: string;
  scale: number;
}

const CJK_FALLBACK = "'Noto Sans KR', 'Noto Sans JP', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif";

export const FONT_SELECT_FONTS: FontOption[] = [
  {
    id: 'ryuryu',
    name: '온글잎 류류체',
    desc: '연필로 사각사각 적은 따뜻한 손글씨',
    nameKey: 'fontNameRyuryu',
    descKey: 'fontDescRyuryu',
    family: `'OngleipRyuryu', ${CJK_FALLBACK}`,
    previewFamily: "'OngleipRyuryu', sans-serif",
    scale: 1.08,
  },
  {
    id: 'kyobo2022',
    name: '교보 손글씨 김혜남',
    desc: '또렷한 볼펜 손편지 느낌 (완성형)',
    nameKey: 'fontNameKyobo',
    descKey: 'fontDescKyobo',
    family: `'KyoboHandwriting2022khn', ${CJK_FALLBACK}`,
    previewFamily: "'KyoboHandwriting2022khn', sans-serif",
    scale: 1.02,
  },
  {
    id: 'nanum-pen',
    name: '나눔손글씨 펜',
    desc: '가는 펜 다이어리의 정석',
    nameKey: 'fontNameNanumPen',
    descKey: 'fontDescNanumPen',
    family: `'Nanum Pen Script', ${CJK_FALLBACK}`,
    previewFamily: "'Nanum Pen Script', sans-serif",
    scale: 1.16,
  },
  {
    id: 'gaegu',
    name: '개구쟁이',
    desc: '동글동글 친근한 연필 노트',
    nameKey: 'fontNameGaegu',
    descKey: 'fontDescGaegu',
    family: `'Gaegu', ${CJK_FALLBACK}`,
    previewFamily: "'Gaegu', sans-serif",
    scale: 1.08,
  },
  {
    id: 'hi-melody',
    name: '하이멜로디',
    desc: '여백이 넉넉한 가벼운 손글씨',
    nameKey: 'fontNameHiMelody',
    descKey: 'fontDescHiMelody',
    family: `'Hi Melody', ${CJK_FALLBACK}`,
    previewFamily: "'Hi Melody', sans-serif",
    scale: 1.12,
  },
  {
    id: 'gamja',
    name: '감자꽃',
    desc: '귀엽고 자연스러운 손글씨',
    nameKey: 'fontNameGamja',
    descKey: 'fontDescGamja',
    family: `'Gamja Flower', ${CJK_FALLBACK}`,
    previewFamily: "'Gamja Flower', sans-serif",
    scale: 1.08,
  },
  {
    id: 'system',
    name: '기본 정자체',
    desc: '깔끔한 산세리프 고딕',
    nameKey: 'fontNameSystem',
    descKey: 'fontDescSystem',
    family: `'Plus Jakarta Sans', 'Noto Sans KR', -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', sans-serif`,
    previewFamily: "'Plus Jakarta Sans', -apple-system, sans-serif",
    scale: 1.0,
  },
];

export function fontDisplayName(font: FontOption, t: Translate): string {
  const localized = t(font.nameKey);
  return localized && localized !== font.nameKey ? localized : font.name;
}

export function fontDisplayDesc(font: FontOption, t: Translate): string {
  const localized = t(font.descKey);
  return localized && localized !== font.descKey ? localized : font.desc;
}

export function isHandwritingFont(id: string | null | undefined): boolean {
  return (FONT_SELECT_HANDWRITING_IDS as readonly string[]).includes(id ?? '');
}

export function findFont(id: string | null | undefined): FontOption {
  for (const f of FONT_SELECT_FONTS) {
    if (f.id === id) return f;
  }
  return FONT_SELECT_FONTS.find((f) => f.id === FONT_SELECT_DEFAULT_ID) ?? FONT_SELECT_FONTS[0];
}

let fontAssetsInjected = false;

export function injectFontSelectAssets(): void {
  if (fontAssetsInjected || typeof document === 'undefined') return;
  fontAssetsInjected = true;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = FONT_SELECT_GOOGLE_FONTS_URL;
  link.setAttribute('data-font-select', '1');
  document.head.appendChild(link);
}

function readInitialFontId(): string {
  try {
    const saved = localStorage.getItem(FONT_SELECT_STORAGE_KEY);
    if (saved) return findFont(saved).id;
  } catch {
    /* ignore */
  }
  return findFont(FONT_SELECT_DEFAULT_ID).id;
}

export interface UseFontSelectResult {
  fonts: FontOption[];
  fontId: string;
  currentFont: FontOption;
  open: boolean;
  openPicker: () => void;
  closePicker: () => void;
  applyFont: (id: string) => void;
}

export function useFontSelect(): UseFontSelectResult {
  const [fontId, setFontId] = useState<string>(readInitialFontId);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    injectFontSelectAssets();
  }, []);

  useLayoutEffect(() => {
    const font = findFont(fontId);
    const root = document.documentElement;
    root.style.setProperty(FONT_SELECT_CSS_VAR, font.family);
    root.style.setProperty(FONT_SELECT_SCALE_VAR, String(font.scale || 1));
    if (isHandwritingFont(font.id)) root.setAttribute(FONT_SELECT_HANDWRITING_ATTR, '1');
    else root.removeAttribute(FONT_SELECT_HANDWRITING_ATTR);
  }, [fontId]);

  const openPicker = useCallback(() => setOpen(true), []);
  const closePicker = useCallback(() => setOpen(false), []);

  const applyFont = useCallback((id: string) => {
    const font = findFont(id);
    setFontId(font.id);
    try {
      localStorage.setItem(FONT_SELECT_STORAGE_KEY, font.id);
    } catch {
      /* ignore */
    }
    setOpen(false);
  }, []);

  return {
    fonts: FONT_SELECT_FONTS,
    fontId,
    currentFont: findFont(fontId),
    open,
    openPicker,
    closePicker,
    applyFont,
  };
}
