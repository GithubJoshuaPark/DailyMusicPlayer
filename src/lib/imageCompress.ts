/**
 * imageCompress — 자켓 이미지 클라이언트 WebP 자동 압축 (PR #8)
 *
 *  · 업로드 전 브라우저에서 자켓 이미지를 긴 변 maxEdge(기본 1024px) 이하로 비율 유지 리사이즈하고
 *    WebP(quality 0.82)로 인코딩해 업로드 크기를 줄인다.
 *    (HQ Functions `createTrackUploadUrl` 은 이미 `image/webp` · `jacket.webp` 를 허용 — 서버 변경 0건)
 *  · 이미 가벼운 WebP(≤ 150KB 이고 긴 변 ≤ 1024px)는 화질 손실 방지를 위해 그대로 돌려준다.
 *  · 디코딩은 `createImageBitmap` → 실패 시 `<img>` element(object URL) 폴백.
 *  · 안전 폴백: 브라우저가 WebP 인코딩을 지원하지 않거나(`blob.type !== 'image/webp'`),
 *    압축 결과가 원본보다 크고 원본이 이미 ≤ 2MB 이면 원본 `File` 을 그대로 돌려준다.
 *  · 압축 후에도 2MB 를 넘으면(드문 경우) quality 를 낮춰(0.68) 1회 재시도하고,
 *    그래도 2MB 를 넘으면 원본을 돌려준다 — 최종 업로드 검증(`validateJacketFile`)에서 거절된다.
 */

export const JACKET_COMPRESS_MAX_EDGE = 1024;
export const JACKET_COMPRESS_QUALITY = 0.82;
export const JACKET_COMPRESS_RETRY_QUALITY = 0.68;
/** 이 크기 이하의 WebP 이면서 긴 변이 maxEdge 이하이면 재인코딩하지 않는다 */
export const JACKET_COMPRESS_SKIP_BYTES = 150 * 1024;
/** 압축 전 원본 선택 한도 — 클라이언트 압축 후 최종 업로드는 2MB 이하 */
export const JACKET_COMPRESS_MAX_INPUT_BYTES = 10 * 1024 * 1024;
/** 최종 업로드 한도 — HQ 서버 제한(2MB) · `trackStore.JACKET_MAX_BYTES` 와 같은 값 */
export const JACKET_COMPRESS_OUTPUT_MAX_BYTES = 2 * 1024 * 1024;

export interface CompressJacketOptions {
  /** 긴 변 최대 픽셀 (기본 1024) */
  maxEdge?: number;
  /** WebP 품질 0~1 (기본 0.82) */
  quality?: number;
  /** 압축 전 원본 최대 바이트 (기본 10MB) */
  maxInputBytes?: number;
}

/** 압축 전/후 비교 — UI 표시줄(`이름 · 원본 → 압축`)에 그대로 쓸 수 있는 값 */
export interface JacketCompressionInfo {
  originalName: string;
  originalSize: number;
  outputName: string;
  outputSize: number;
  /** 파일명 또는 크기가 바뀌었으면 true (압축·WebP 변환·스킵/폴백 구분) */
  changed: boolean;
  savedBytes: number;
  /** 절감률 % (0~100, 정수) */
  savedPercent: number;
}

interface FileSizeLike {
  name: string;
  size: number;
}

/**
 * 압축 결과를 UI 표시용 정보로 요약한다.
 * 원본을 그대로 돌려준 경우(작은 WebP 스킵 · 안전 폴백) changed=false.
 */
export function compressedInfo(original: FileSizeLike, output: FileSizeLike): JacketCompressionInfo {
  const originalSize = Math.max(0, Number(original.size) || 0);
  const outputSize = Math.max(0, Number(output.size) || 0);
  const savedBytes = Math.max(0, originalSize - outputSize);
  const savedPercent = originalSize > 0 ? Math.round((savedBytes / originalSize) * 100) : 0;
  const changed = output.name !== original.name || outputSize !== originalSize;
  return {
    originalName: original.name,
    originalSize,
    outputName: output.name,
    outputSize,
    changed,
    savedBytes,
    savedPercent,
  };
}

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
}

const ALLOWED_IMAGE_TYPES = ['image/webp', 'image/jpeg', 'image/jpg', 'image/png'];
const ALLOWED_IMAGE_EXTS = ['webp', 'jpg', 'jpeg', 'png'];

function isAllowedImage(file: File): boolean {
  const type = String(file.type || '').toLowerCase();
  if (ALLOWED_IMAGE_TYPES.includes(type)) return true;
  const name = String(file.name || '').toLowerCase();
  const dot = name.lastIndexOf('.');
  return dot >= 0 && ALLOWED_IMAGE_EXTS.includes(name.slice(dot + 1));
}

function clampQuality(value: number): number {
  if (!Number.isFinite(value)) return JACKET_COMPRESS_QUALITY;
  return Math.min(1, Math.max(0.1, value));
}

/** `foo.png` → `foo.webp` (확장자만 WebP 로 교체 · 경로 문자 제거) */
function toWebpName(name: string): string {
  const raw = String(name || '').trim();
  const dot = raw.lastIndexOf('.');
  const base = dot > 0 ? raw.slice(0, dot) : raw;
  const cleaned = base.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'jacket';
  return `${cleaned}.webp`;
}

async function decodeWithImageElement(file: File): Promise<DecodedImage> {
  return await new Promise<DecodedImage>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      if (!width || !height) {
        URL.revokeObjectURL(url);
        reject(new Error('jacket-decode-empty'));
        return;
      }
      resolve({
        source: img,
        width,
        height,
        release: () => URL.revokeObjectURL(url),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('jacket-decode-failed'));
    };
    img.src = url;
  });
}

async function decodeImage(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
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
  return await decodeWithImageElement(file);
}

function canvasToWebp(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise<Blob | null>((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), 'image/webp', quality);
    } catch {
      resolve(null);
    }
  });
}

/**
 * 자켓 이미지를 WebP 로 압축한다.
 *
 * @param file 원본 이미지 File (WebP · JPG · PNG)
 * @param options maxEdge(1024) · quality(0.82) · maxInputBytes(10MB)
 * @returns 압축된 `*.webp` File — 스킵·안전 폴백이면 원본 `file` 그대로
 */
export async function compressJacketImage(file: File, options: CompressJacketOptions = {}): Promise<File> {
  if (!file || file.size < 1) throw new Error('jacket-empty-file');
  if (!isAllowedImage(file)) throw new Error('jacket-unsupported-type');

  const maxEdge = Math.max(1, Math.round(options.maxEdge ?? JACKET_COMPRESS_MAX_EDGE));
  const quality = clampQuality(options.quality ?? JACKET_COMPRESS_QUALITY);
  const maxInputBytes = options.maxInputBytes ?? JACKET_COMPRESS_MAX_INPUT_BYTES;
  if (file.size > maxInputBytes) throw new Error('jacket-input-too-large');

  let decoded: DecodedImage;
  try {
    decoded = await decodeImage(file);
  } catch {
    /* 디코딩 불가 → 원본 유지 (최종 검증에서 처리) */
    return file;
  }

  try {
    const { width, height } = decoded;
    const longEdge = Math.max(width, height);

    /* 이미 가볍고 충분히 작은 WebP 는 화질 손실 방지 — 그대로 */
    if (file.type === 'image/webp' && file.size <= JACKET_COMPRESS_SKIP_BYTES && longEdge <= maxEdge) {
      return file;
    }

    const scale = longEdge > maxEdge ? maxEdge / longEdge : 1;
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, targetW, targetH);
    ctx.drawImage(decoded.source, 0, 0, targetW, targetH);

    let blob = await canvasToWebp(canvas, quality);
    /* 브라우저가 WebP 인코딩을 지원하지 않으면(다른 형식으로 떨어짐) 원본 유지 */
    if (!blob || blob.type !== 'image/webp') return file;

    /* 압축 후에도 2MB 초과(드문 경우) → 품질을 낮춰 1회 재시도 */
    if (blob.size > JACKET_COMPRESS_OUTPUT_MAX_BYTES) {
      const retry = await canvasToWebp(canvas, Math.min(quality, JACKET_COMPRESS_RETRY_QUALITY));
      if (retry && retry.type === 'image/webp') blob = retry;
    }
    if (blob.size > JACKET_COMPRESS_OUTPUT_MAX_BYTES) return file;

    /* 압축 결과가 원본보다 크면(원본이 이미 2MB 이하) 원본 유지 — 손해 없음 */
    if (blob.size >= file.size && file.size <= JACKET_COMPRESS_OUTPUT_MAX_BYTES) return file;

    return new File([blob], toWebpName(file.name), { type: 'image/webp', lastModified: Date.now() });
  } finally {
    decoded.release();
  }
}
