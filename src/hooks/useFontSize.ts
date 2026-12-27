import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

/**
 * PickleFontSize — 공통 HUD 4단계 글자 크기 토글 (0 / +2 / +4 / +6 px) · 형제 프로젝트와 같은 규칙
 *
 *  - localStorage 키 `dmp:font-size-step` · 단계 [0, +2, +4, +6]px · 저장 값이 없을 때의 기본은 1(step 1 = +2px)
 *  - `html` 의 `--fs-delta` 변수 · `data-fs-step` 속성 · 텍스트가 있는 DOM 요소를 base+delta 로 직접 스케일
 *  - 제외: `.pkl-fs-btn` · `.pkl-fs-badge` · `[data-fs-lock]` · `.topbar` · `.dock` (HUD 고정)
 *  - 텍스트가 있는 요소마다 최초 computed font-size 를 `data-pkl-fs-base` 에 기억 → base+delta,
 *    line-height 가 좁으면 1.35 로 보정, 0단계로 돌아오면 되돌림
 *  - step > 0 일 때만 MutationObserver(childList · subtree)로 새 노드에 rAF 재적용
 */

export const FONT_SIZE_STEPS = [0, 2, 4, 6] as const;
export const FONT_SIZE_DEFAULT_STEP = 1;
export const FONT_SIZE_STORAGE_KEY = 'dmp:font-size-step';
const FONT_SIZE_BASE_EXCLUDE = ['.pkl-fs-btn', '.pkl-fs-badge', '[data-fs-lock]'];
const FONT_SIZE_APP_EXCLUDE = ['.topbar', '.dock'];

const EXCLUDED_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'PATH', 'IMG', 'CANVAS', 'VIDEO', 'AUDIO', 'BR', 'HR', 'INPUT', 'TEXTAREA']);

function hasDirectText(el: Element): boolean {
  for (let i = 0; i < el.childNodes.length; i++) {
    const n = el.childNodes[i];
    if (n.nodeType === 3 && n.nodeValue && n.nodeValue.trim().length > 0) return true;
  }
  return false;
}

function isExcluded(el: Element, excludeList: string[]): boolean {
  if (EXCLUDED_TAGS.has(el.tagName)) return true;
  if (el.hasAttribute('data-fs-lock')) return true;
  if (el.closest('.pkl-fs-btn, .pkl-fs-badge, [data-fs-lock]')) return true;
  for (let i = 0; i < excludeList.length; i++) {
    if (el.closest(excludeList[i])) return true;
  }
  return false;
}

export function applyFontSizeToSubtree(rootEl: HTMLElement | null, excludeList: string[], delta: number): void {
  if (!rootEl) return;
  const nodes = rootEl.querySelectorAll('*');
  const targets: HTMLElement[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i] as HTMLElement;
    if (isExcluded(el, excludeList)) continue;
    if (!hasDirectText(el)) continue;
    targets.push(el);
    if (!el.dataset.pklFsBase) {
      const cs = window.getComputedStyle(el);
      const fs = parseFloat(cs.fontSize);
      if (!fs || Number.isNaN(fs)) continue;
      el.dataset.pklFsBase = String(fs);
      const lh = parseFloat(cs.lineHeight);
      if (lh && !Number.isNaN(lh)) el.dataset.pklLhBase = String(lh);
    }
  }
  for (let i = 0; i < targets.length; i++) {
    const el = targets[i];
    if (!el.dataset.pklFsBase) continue;
    const base = parseFloat(el.dataset.pklFsBase);
    if (delta === 0) {
      el.style.removeProperty('font-size');
      if (el.dataset.pklLhAdjusted) {
        el.style.removeProperty('line-height');
        delete el.dataset.pklLhAdjusted;
      }
    } else {
      const nextFs = base + delta;
      el.style.fontSize = `${nextFs}px`;
      const lhBase = parseFloat(el.dataset.pklLhBase || '0');
      if (lhBase > 0 && lhBase < nextFs * 1.18) {
        el.style.lineHeight = '1.35';
        el.dataset.pklLhAdjusted = '1';
      }
    }
  }
}

export function fontSizeLabel(delta: number, lang: string): string {
  if (delta === 0) {
    if (lang === 'en') return 'Font size: Default (+0)';
    if (lang === 'ja') return '文字サイズ: 標準 (+0)';
    return '글자 크기: 기본 (+0)';
  }
  if (lang === 'en') return `Font size: +${delta}px`;
  if (lang === 'ja') return `文字サイズ: +${delta}px`;
  return `글자 크기: +${delta}px`;
}

export function fontSizeBadgeText(delta: number, lang: string): string {
  if (delta === 0) {
    if (lang === 'en') return 'Font size: Default';
    if (lang === 'ja') return '文字サイズ: 標準';
    return '글자 크기: 기본';
  }
  if (lang === 'en') return `Font size: +${delta}px`;
  if (lang === 'ja') return `文字サイズ: +${delta}px`;
  return `글자 크기: +${delta}px`;
}

function readStoredStep(storageKey: string): number {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw === null) return FONT_SIZE_DEFAULT_STEP;
    const saved = parseInt(raw, 10);
    if (saved >= 0 && saved < FONT_SIZE_STEPS.length) return saved;
  } catch {
    /* ignore */
  }
  return FONT_SIZE_DEFAULT_STEP;
}

export interface FontSizeBadgeState {
  visible: boolean;
  text: string;
}

export interface UseFontSizeResult {
  step: number;
  delta: number;
  label: string;
  badge: FontSizeBadgeState;
  cycle: () => void;
}

export function useFontSize(lang: string): UseFontSizeResult {
  const excludeList = useMemo(() => FONT_SIZE_BASE_EXCLUDE.concat(FONT_SIZE_APP_EXCLUDE), []);
  const [step, setStepState] = useState<number>(() => readStoredStep(FONT_SIZE_STORAGE_KEY));
  const [badge, setBadge] = useState<FontSizeBadgeState>({ visible: false, text: '' });

  const stepRef = useRef(step);
  stepRef.current = step;
  const langRef = useRef(lang);
  langRef.current = lang;
  const timerRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const delta = FONT_SIZE_STEPS[step];
    document.documentElement.style.setProperty('--fs-delta', `${delta}px`);
    document.documentElement.dataset.fsStep = String(step);
    applyFontSizeToSubtree(document.body, excludeList, delta);
  }, [step, excludeList]);

  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return undefined;
    let rafScheduled = false;
    let rafId = 0;
    const observer = new MutationObserver(() => {
      if (FONT_SIZE_STEPS[stepRef.current] === 0) return;
      if (rafScheduled) return;
      rafScheduled = true;
      rafId = requestAnimationFrame(() => {
        rafScheduled = false;
        applyFontSizeToSubtree(document.body, excludeList, FONT_SIZE_STEPS[stepRef.current]);
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [excludeList]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    []
  );

  const cycle = useCallback(() => {
    const next = (stepRef.current + 1) % FONT_SIZE_STEPS.length;
    stepRef.current = next;
    try {
      localStorage.setItem(FONT_SIZE_STORAGE_KEY, String(next));
    } catch {
      /* ignore */
    }
    setStepState(next);
    const delta = FONT_SIZE_STEPS[next];
    setBadge({ visible: true, text: fontSizeBadgeText(delta, langRef.current) });
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setBadge((prev) => ({ ...prev, visible: false }));
    }, 1300);
  }, []);

  const delta = FONT_SIZE_STEPS[step];

  return {
    step,
    delta,
    label: fontSizeLabel(delta, lang),
    badge,
    cycle,
  };
}
