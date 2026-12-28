/**
 * jacketTheme — 자켓 이미지 밝기(`isDark`) 분석 유틸 (PR #12)
 *
 *  · WCAG 상대 휘도 공식으로 자켓 이미지의 평균 밝기를 계산한다.
 *      linear(c) = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ^ 2.4   (sRGB 선형화)
 *      luminance = 0.2126 * R + 0.7152 * G + 0.0722 * B                     (0~1)
 *  · 이미지를 64×64 이하 오프스크린 캔버스에 비율 유지로 축소해 그린 뒤 픽셀 평균을 낸다.
 *  · 기준: `luminance < 0.45` → `isDark: true` (어두운 자켓 → 다크 테마), `>= 0.45` → `isDark: false`.
 *  · CORS · 디코딩 · 캔버스 taint 등 어떤 실패에서도 예외를 던지지 않고 `null` 을 돌려준다
 *    (호출자는 기존 사용자 테마를 그대로 유지 — 콘솔·페이지 에러 0).
 *  · `track.isDark` 가 boolean 으로 이미 있으면 App 은 이 함수를 부르지 않는다(재분석 생략).
 *    아직 없는 기존 트랙(undefined)만 `analyzeJacketUrl(jacketSrc)` 로 1회 로컬 폴백 분석한다.
 */

export const JACKET_DARK_THRESHOLD = 0.45;
export const JACKET_ANALYZE_MAX_EDGE = 64;

export interface JacketThemeResult {
  isDark: boolean;
  /** WCAG 상대 휘도 평균 (0 = 검정 ~ 1 = 흰색) */
  luminance: number;
}

/** sRGB 채널(0~1) → 선형광 값 */
export function srgbToLinear(channel: number): number {
  const c = Math.min(1, Math.max(0, channel));
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** WCAG 상대 휘도 (R·G·B 0~255) */
export function relativeLuminance(r: number, g: number, b: number): number {
  return 0.2126 * srgbToLinear(r / 255) + 0.7152 * srgbToLinear(g / 255) + 0.0722 * srgbToLinear(b / 255);
}

interface DrawableImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
}

async function decodeBlob(blob: Blob): Promise<DrawableImage | null> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      const width = bitmap.width;
      const height = bitmap.height;
      if (!width || !height) {
        try {
          bitmap.close();
        } catch {
          /* ignore */
        }
        return null;
      }
      return {
        source: bitmap,
        width,
        height,
        release: () => {
          try {
            bitmap.close();
          } catch {
            /* ignore */
          }
        },
      };
    } catch {
      /* createImageBitmap 미지원 · 디코딩 실패 → <img> 폴백 */
    }
  }
  return await new Promise<DrawableImage | null>((resolve) => {
    let url = '';
    try {
      url = URL.createObjectURL(blob);
    } catch {
      resolve(null);
      return;
    }
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      if (!width || !height) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          /* ignore */
        }
        resolve(null);
        return;
      }
      resolve({
        source: img,
        width,
        height,
        release: () => {
          try {
            URL.revokeObjectURL(url);
          } catch {
            /* ignore */
          }
        },
      });
    };
    img.onerror = () => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* ignore */
      }
      resolve(null);
    };
    img.src = url;
  });
}

function waitForImage(img: HTMLImageElement): Promise<HTMLImageElement | null> {
  if (img.complete && img.naturalWidth > 0) return Promise.resolve(img);
  const src = img.getAttribute('src') || img.src || '';
  if (!src) return Promise.resolve(null);
  return new Promise<HTMLImageElement | null>((resolve) => {
    let done = false;
    let timer: number | null = null;
    const finish = (value: HTMLImageElement | null): void => {
      if (done) return;
      done = true;
      if (timer !== null) window.clearTimeout(timer);
      img.removeEventListener('load', onLoad);
      img.removeEventListener('error', onError);
      resolve(value);
    };
    const onLoad = (): void => finish(img);
    const onError = (): void => finish(null);
    img.addEventListener('load', onLoad);
    img.addEventListener('error', onError);
    timer = window.setTimeout(() => finish(null), 8000);
    if (img.complete && img.naturalWidth > 0) finish(img);
  });
}

function drawAndAnalyze(source: CanvasImageSource, width: number, height: number): JacketThemeResult | null {
  try {
    const scale = Math.min(1, JACKET_ANALYZE_MAX_EDGE / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, targetW, targetH);
    ctx.drawImage(source, 0, 0, targetW, targetH);
    /* CORS 로 읽은 이미지가 아니면 getImageData 가 SecurityError(tainted canvas) 를 던진다 → catch → null */
    const data = ctx.getImageData(0, 0, targetW, targetH).data;
    let sum = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 8) continue;
      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];
      if (a < 255) {
        /* 반투명 픽셀은 흰 배경 위에 합성한 값으로 계산 */
        const alpha = a / 255;
        const bg = 255 * (1 - alpha);
        r = Math.round(r * alpha + bg);
        g = Math.round(g * alpha + bg);
        b = Math.round(b * alpha + bg);
      }
      sum += relativeLuminance(r, g, b);
      count += 1;
    }
    if (!count) return null;
    const luminance = sum / count;
    return { isDark: luminance < JACKET_DARK_THRESHOLD, luminance };
  } catch {
    return null;
  }
}

/**
 * 자켓 이미지의 WCAG 상대 휘도를 분석해 `isDark` 를 판정한다.
 * 실패(CORS · 디코딩 · 빈 이미지 등) 시 `null` — 예외를 던지지 않는다.
 */
export async function analyzeJacketIsDark(
  source: File | Blob | HTMLImageElement
): Promise<JacketThemeResult | null> {
  try {
    if (!source) return null;
    if (typeof HTMLImageElement !== 'undefined' && source instanceof HTMLImageElement) {
      const img = await waitForImage(source);
      if (!img) return null;
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      if (!width || !height) return null;
      return drawAndAnalyze(img, width, height);
    }
    const blob = source as Blob;
    if (typeof blob.size === 'number' && blob.size < 1) return null;
    const decoded = await decodeBlob(blob);
    if (!decoded) return null;
    try {
      return drawAndAnalyze(decoded.source, decoded.width, decoded.height);
    } finally {
      decoded.release();
    }
  } catch {
    return null;
  }
}

/**
 * URL 의 자켓 이미지를 CORS 허용 모드로 읽어 `analyzeJacketIsDark` 를 적용한다.
 * `track.isDark` 가 아직 없는 기존 트랙의 1회 로컬 폴백 분석용. 실패 시 `null`.
 */
export async function analyzeJacketUrl(url: string): Promise<JacketThemeResult | null> {
  const src = String(url || '').trim();
  if (!src) return null;
  try {
    const img = new Image();
    img.decoding = 'async';
    if (/^https?:/i.test(src)) img.crossOrigin = 'anonymous';
    const loaded = await new Promise<HTMLImageElement | null>((resolve) => {
      let done = false;
      let timer: number | null = null;
      const finish = (value: HTMLImageElement | null): void => {
        if (done) return;
        done = true;
        if (timer !== null) window.clearTimeout(timer);
        resolve(value);
      };
      img.onload = () => finish(img);
      img.onerror = () => finish(null);
      timer = window.setTimeout(() => finish(null), 8000);
      img.src = src;
    });
    if (!loaded) return null;
    return await analyzeJacketIsDark(loaded);
  } catch {
    return null;
  }
}
