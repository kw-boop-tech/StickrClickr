/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type PhotoCutShape =
  | 'diecut'
  | 'rounded_rect'
  | 'circle'
  | 'oval'
  | 'heart'
  | 'star'
  | 'stamp';

export interface PhotoStickerSettings {
  shape: PhotoCutShape;
  removeBackground: boolean;
  bgTolerance: number; // 0..100
  bgColorHex: string | null; // null = auto-sample from photo corners
  borderSizeMm: number; // 0..8 mm white vinyl offset border
  showCutLine: boolean; // draw subtle hairline guide on preview/print edge
  zoom: number; // 1..3
  panX: number; // -1..1
  panY: number; // -1..1
  rotationDeg: number; // -180..180
  brightness: number; // 50..150 (%)
  contrast: number; // 50..150 (%)
  saturation: number; // 0..200 (%)
}

export const DEFAULT_PHOTO_STICKER_SETTINGS: PhotoStickerSettings = {
  shape: 'rounded_rect',
  removeBackground: false,
  bgTolerance: 28,
  bgColorHex: null,
  borderSizeMm: 3,
  showCutLine: true,
  zoom: 1,
  panX: 0,
  panY: 0,
  rotationDeg: 0,
  brightness: 100,
  contrast: 105,
  saturation: 108,
};

export interface LoadedPhotoSource {
  file: File;
  title: string;
  objectUrl: string;
  image: HTMLImageElement;
  naturalWidth: number;
  naturalHeight: number;
  aspectRatio: number;
  sampledCornerHex: string;
}

export interface RenderedStickerResult {
  canvas: HTMLCanvasElement;
  dataUrl: string;
  widthPx: number;
  heightPx: number;
  aspectRatio: number;
  /** Normalized 0..1 contour polygon points (for SVG cut path on diecut mode). */
  cutContourNormalized: Array<{ x: number; y: number }>;
  /** True when the rendered sticker has transparent exterior pixels. */
  hasTransparency: boolean;
}

export const MAX_PHOTO_FILE_BYTES = 25 * 1024 * 1024; // 25 MB safety guard

export const PHOTO_SHAPE_OPTIONS: ReadonlyArray<{
  id: PhotoCutShape;
  label: string;
  shortLabel: string;
}> = [
  { id: 'diecut', label: 'Die-Cut Contour', shortLabel: 'DIE-CUT' },
  { id: 'rounded_rect', label: 'Rounded Photo', shortLabel: 'ROUND' },
  { id: 'circle', label: 'Circle', shortLabel: 'CIRCLE' },
  { id: 'oval', label: 'Oval', shortLabel: 'OVAL' },
  { id: 'heart', label: 'Heart', shortLabel: 'HEART' },
  { id: 'star', label: 'Star', shortLabel: 'STAR' },
  { id: 'stamp', label: 'Stamp Edge', shortLabel: 'STAMP' },
] as const;

export function isJpegFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  return mime === 'image/jpeg' || mime === 'image/jpg' || name.endsWith('.jpg') || name.endsWith('.jpeg');
}

export function isSupportedPhotoFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  if (
    mime === 'image/jpeg' ||
    mime === 'image/jpg' ||
    mime === 'image/png' ||
    mime === 'image/webp' ||
    mime === 'image/gif'
  ) {
    return true;
  }
  return /\.(jpe?g|png|webp|gif)$/i.test(name);
}

function cleanTitleFromFilename(name: string): string {
  const cleaned = (name || 'Photo Sticker')
    .replace(/\.[^/.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  return cleaned.slice(0, 48) || 'Photo Sticker';
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [255, 255, 255];
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [
    Number.isFinite(r) ? r : 255,
    Number.isFinite(g) ? g : 255,
    Number.isFinite(b) ? b : 255,
  ];
}

function sampleAverageCornerColor(img: HTMLImageElement): string {
  const sampleSize = 64;
  const c = document.createElement('canvas');
  c.width = sampleSize;
  c.height = sampleSize;
  const ctx = c.getContext('2d');
  if (!ctx) return '#ffffff';
  ctx.drawImage(img, 0, 0, sampleSize, sampleSize);
  const data = ctx.getImageData(0, 0, sampleSize, sampleSize).data;

  const points: Array<[number, number]> = [
    [2, 2],
    [sampleSize - 3, 2],
    [2, sampleSize - 3],
    [sampleSize - 3, sampleSize - 3],
    [4, 4],
    [sampleSize - 5, 4],
  ];
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  for (const [x, y] of points) {
    const idx = (y * sampleSize + x) * 4;
    rSum += data[idx];
    gSum += data[idx + 1];
    bSum += data[idx + 2];
  }
  const n = points.length;
  return rgbToHex(rSum / n, gSum / n, bSum / n);
}

export async function loadPhotoFile(file: File): Promise<LoadedPhotoSource> {
  if (!isSupportedPhotoFile(file)) {
    throw new Error('Please choose a JPEG, PNG, or WebP photo file.');
  }
  if (file.size > MAX_PHOTO_FILE_BYTES) {
    throw new Error('Photo is larger than 25 MB. Please choose a smaller image.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode this photo file.'));
      el.src = objectUrl;
    });

    const naturalWidth = image.naturalWidth || image.width || 1000;
    const naturalHeight = image.naturalHeight || image.height || 1000;
    const sampledCornerHex = sampleAverageCornerColor(image);

    return {
      file,
      title: cleanTitleFromFilename(file.name),
      objectUrl,
      image,
      naturalWidth,
      naturalHeight,
      aspectRatio: naturalWidth / Math.max(1, naturalHeight),
      sampledCornerHex,
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

export function disposePhotoSource(source: LoadedPhotoSource | null): void {
  if (source?.objectUrl) {
    URL.revokeObjectURL(source.objectUrl);
  }
}

/**
 * Flood-fills connected exterior background pixels matching the sampled/selected color
 * with soft edge feathering to minimize jagged halos around photo subjects.
 */
function knockOutExteriorBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  targetRgb: [number, number, number],
  tolerancePct: number,
): void {
  const imageData = ctx.getImageData(0, 0, width, height);
  const { data } = imageData;
  const total = width * height;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  // Perceptual RGB distance threshold (max Euclidean ~441.67)
  const hardDist = 14 + (tolerancePct / 100) * 165;
  const softDist = hardDist + 24;
  const hardDistSq = hardDist * hardDist;
  const softDistSq = softDist * softDist;

  const [tr, tg, tb] = targetRgb;
  const colorDistSq = (idx: number) => {
    const dr = data[idx] - tr;
    const dg = data[idx + 1] - tg;
    const db = data[idx + 2] - tb;
    // Slightly weight green channel for natural human perception
    return dr * dr * 0.95 + dg * dg * 1.1 + db * db * 0.95;
  };

  const pushIfMatch = (x: number, y: number) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const p = y * width + x;
    if (visited[p]) return;
    const idx = p * 4;
    if (data[idx + 3] === 0 || colorDistSq(idx) <= hardDistSq) {
      visited[p] = 1;
      queue[tail++] = p;
    }
  };

  // Seed flood fill along all 4 image edges
  for (let x = 0; x < width; x++) {
    pushIfMatch(x, 0);
    pushIfMatch(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    pushIfMatch(0, y);
    pushIfMatch(width - 1, y);
  }

  while (head < tail) {
    const p = queue[head++];
    data[p * 4 + 3] = 0;
    const px = p % width;
    const py = (p - px) / width;
    pushIfMatch(px + 1, py);
    pushIfMatch(px - 1, py);
    pushIfMatch(px, py + 1);
    pushIfMatch(px, py - 1);
  }

  // Soft 1-px feather on boundary pixels adjacent to removed background
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      if (visited[p]) continue;
      if (
        visited[p - 1] ||
        visited[p + 1] ||
        visited[p - width] ||
        visited[p + width]
      ) {
        const idx = p * 4;
        const dSq = colorDistSq(idx);
        if (dSq <= softDistSq) {
          const d = Math.sqrt(dSq);
          const ratio = Math.max(0, Math.min(1, (d - hardDist) / (softDist - hardDist)));
          data[idx + 3] = Math.round(data[idx + 3] * ratio * 0.85);
        }
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);
}

/**
 * Draws a geometric sticker silhouette path into a 2D context inside (x, y, w, h).
 */
export function traceShapePath(
  ctx: CanvasRenderingContext2D,
  shape: Exclude<PhotoCutShape, 'diecut'>,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const cx = x + w / 2;
  const cy = y + h / 2;

  ctx.beginPath();
  if (shape === 'circle') {
    const r = Math.min(w, h) / 2;
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
  } else if (shape === 'oval') {
    ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else if (shape === 'rounded_rect') {
    const r = Math.min(w, h) * 0.085;
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
  } else if (shape === 'heart') {
    const topY = y + h * 0.28;
    const bottomY = y + h * 0.96;
    ctx.moveTo(cx, bottomY);
    ctx.bezierCurveTo(x + w * 0.02, y + h * 0.66, x + w * 0.02, y + h * 0.08, cx, topY);
    ctx.bezierCurveTo(x + w * 0.98, y + h * 0.08, x + w * 0.98, y + h * 0.66, cx, bottomY);
  } else if (shape === 'star') {
    const spikes = 5;
    const outerR = Math.min(w, h) * 0.5;
    const innerR = outerR * 0.45;
    for (let i = 0; i < spikes * 2; i++) {
      const angle = (i * Math.PI) / spikes - Math.PI / 2;
      const r = i % 2 === 0 ? outerR : innerR;
      const px = cx + Math.cos(angle) * r * (w / Math.max(1, Math.min(w, h)) * 0.98 > 1.05 ? 1 : 1);
      const py = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
  } else if (shape === 'stamp') {
    // Perforated stamp outer contour using small scalloped arcs
    const rTooth = Math.max(4, Math.min(w, h) * 0.022);
    const stepTarget = rTooth * 3.1;
    const countX = Math.max(6, Math.round(w / stepTarget));
    const countY = Math.max(6, Math.round(h / stepTarget));
    const dx = w / countX;
    const dy = h / countY;

    ctx.moveTo(x, y);
    for (let i = 0; i < countX; i++) {
      const midX = x + (i + 0.5) * dx;
      ctx.lineTo(midX - rTooth, y);
      ctx.arc(midX, y, rTooth, Math.PI, 0, true);
    }
    ctx.lineTo(x + w, y);
    for (let j = 0; j < countY; j++) {
      const midY = y + (j + 0.5) * dy;
      ctx.lineTo(x + w, midY - rTooth);
      ctx.arc(x + w, midY, rTooth, -Math.PI / 2, Math.PI / 2, true);
    }
    ctx.lineTo(x + w, y + h);
    for (let i = countX - 1; i >= 0; i--) {
      const midX = x + (i + 0.5) * dx;
      ctx.lineTo(midX + rTooth, y + h);
      ctx.arc(midX, y + h, rTooth, 0, Math.PI, true);
    }
    ctx.lineTo(x, y + h);
    for (let j = countY - 1; j >= 0; j--) {
      const midY = y + (j + 0.5) * dy;
      ctx.lineTo(x, midY + rTooth);
      ctx.arc(x, midY, rTooth, Math.PI / 2, -Math.PI / 2, true);
    }
  }
  ctx.closePath();
}

/**
 * Generates an SVG path `d` string for geometric shapes inside (x, y, w, h),
 * used for exact vector cut contours in Cricut-compatible SVG exports.
 */
export function buildGeometricCutSvgPath(
  shape: Exclude<PhotoCutShape, 'diecut'>,
  x: number,
  y: number,
  w: number,
  h: number,
): string {
  const f = (n: number) => n.toFixed(2);
  const cx = x + w / 2;
  const cy = y + h / 2;

  if (shape === 'circle') {
    const r = Math.min(w, h) / 2;
    return `M ${f(cx - r)} ${f(cy)} A ${f(r)} ${f(r)} 0 1 0 ${f(cx + r)} ${f(cy)} A ${f(r)} ${f(r)} 0 1 0 ${f(cx - r)} ${f(cy)} Z`;
  }
  if (shape === 'oval') {
    const rx = w / 2;
    const ry = h / 2;
    return `M ${f(cx - rx)} ${f(cy)} A ${f(rx)} ${f(ry)} 0 1 0 ${f(cx + rx)} ${f(cy)} A ${f(rx)} ${f(ry)} 0 1 0 ${f(cx - rx)} ${f(cy)} Z`;
  }
  if (shape === 'rounded_rect') {
    const r = Math.min(w, h) * 0.085;
    return [
      `M ${f(x + r)} ${f(y)}`,
      `L ${f(x + w - r)} ${f(y)}`,
      `Q ${f(x + w)} ${f(y)} ${f(x + w)} ${f(y + r)}`,
      `L ${f(x + w)} ${f(y + h - r)}`,
      `Q ${f(x + w)} ${f(y + h)} ${f(x + w - r)} ${f(y + h)}`,
      `L ${f(x + r)} ${f(y + h)}`,
      `Q ${f(x)} ${f(y + h)} ${f(x)} ${f(y + h - r)}`,
      `L ${f(x)} ${f(y + r)}`,
      `Q ${f(x)} ${f(y)} ${f(x + r)} ${f(y)} Z`,
    ].join(' ');
  }
  if (shape === 'heart') {
    const topY = y + h * 0.28;
    const bottomY = y + h * 0.96;
    return [
      `M ${f(cx)} ${f(bottomY)}`,
      `C ${f(x + w * 0.02)} ${f(y + h * 0.66)} ${f(x + w * 0.02)} ${f(y + h * 0.08)} ${f(cx)} ${f(topY)}`,
      `C ${f(x + w * 0.98)} ${f(y + h * 0.08)} ${f(x + w * 0.98)} ${f(y + h * 0.66)} ${f(cx)} ${f(bottomY)} Z`,
    ].join(' ');
  }
  if (shape === 'star') {
    const spikes = 5;
    const outerR = Math.min(w, h) * 0.5;
    const innerR = outerR * 0.45;
    const pts: string[] = [];
    for (let i = 0; i < spikes * 2; i++) {
      const angle = (i * Math.PI) / spikes - Math.PI / 2;
      const r = i % 2 === 0 ? outerR : innerR;
      const px = cx + Math.cos(angle) * r;
      const py = cy + Math.sin(angle) * r;
      pts.push(`${i === 0 ? 'M' : 'L'} ${f(px)} ${f(py)}`);
    }
    return `${pts.join(' ')} Z`;
  }
  // Stamp: clean outer bounding rect for easy kiss-cut or matching scallops
  const rTooth = Math.max(4, Math.min(w, h) * 0.022);
  const stepTarget = rTooth * 3.1;
  const countX = Math.max(6, Math.round(w / stepTarget));
  const countY = Math.max(6, Math.round(h / stepTarget));
  const dx = w / countX;
  const dy = h / countY;
  const segs: string[] = [`M ${f(x)} ${f(y)}`];
  for (let i = 0; i < countX; i++) {
    const midX = x + (i + 0.5) * dx;
    segs.push(`L ${f(midX - rTooth)} ${f(y)} A ${f(rTooth)} ${f(rTooth)} 0 0 0 ${f(midX + rTooth)} ${f(y)}`);
  }
  segs.push(`L ${f(x + w)} ${f(y)}`);
  for (let j = 0; j < countY; j++) {
    const midY = y + (j + 0.5) * dy;
    segs.push(`L ${f(x + w)} ${f(midY - rTooth)} A ${f(rTooth)} ${f(rTooth)} 0 0 0 ${f(x + w)} ${f(midY + rTooth)}`);
  }
  segs.push(`L ${f(x + w)} ${f(y + h)}`);
  for (let i = countX - 1; i >= 0; i--) {
    const midX = x + (i + 0.5) * dx;
    segs.push(`L ${f(midX + rTooth)} ${f(y + h)} A ${f(rTooth)} ${f(rTooth)} 0 0 0 ${f(midX - rTooth)} ${f(y + h)}`);
  }
  segs.push(`L ${f(x)} ${f(y + h)}`);
  for (let j = countY - 1; j >= 0; j--) {
    const midY = y + (j + 0.5) * dy;
    segs.push(`L ${f(x)} ${f(midY + rTooth)} A ${f(rTooth)} ${f(rTooth)} 0 0 0 ${f(x)} ${f(midY - rTooth)}`);
  }
  segs.push('Z');
  return segs.join(' ');
}

/**
 * Extracts a simplified outer alpha contour polygon using radial sampling from center
 * or Moore boundary tracing, normalized to 0..1 coordinates for SVG cut paths.
 */
function extractAlphaContourNormalized(
  canvas: HTMLCanvasElement,
  samples = 96,
): Array<{ x: number; y: number }> {
  const traceMax = 192;
  const scale = Math.min(1, traceMax / Math.max(canvas.width, canvas.height));
  const w = Math.max(8, Math.round(canvas.width * scale));
  const h = Math.max(8, Math.round(canvas.height * scale));
  const tCanvas = document.createElement('canvas');
  tCanvas.width = w;
  tCanvas.height = h;
  const tCtx = tCanvas.getContext('2d');
  if (!tCtx) {
    return [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ];
  }
  tCtx.drawImage(canvas, 0, 0, w, h);
  const { data } = tCtx.getImageData(0, 0, w, h);
  const isOpaque = (x: number, y: number) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return false;
    return data[(y * w + x) * 4 + 3] > 24;
  };

  // Find bounding box centroid
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (isOpaque(x, y)) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX || maxY <= minY) {
    return [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ];
  }

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const maxR = Math.hypot(w, h) * 0.6;
  const points: Array<{ x: number; y: number }> = [];

  for (let i = 0; i < samples; i++) {
    const angle = (i / samples) * Math.PI * 2;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    let foundX = cx;
    let foundY = cy;
    // Ray-march inward from outside to capture outer die-cut silhouette tightly
    for (let r = maxR; r >= 0; r -= 1) {
      const px = Math.round(cx + dx * r);
      const py = Math.round(cy + dy * r);
      if (isOpaque(px, py)) {
        foundX = px;
        foundY = py;
        break;
      }
    }
    points.push({
      x: Math.max(0, Math.min(1, foundX / w)),
      y: Math.max(0, Math.min(1, foundY / h)),
    });
  }

  return points;
}

/**
 * Dilates a silhouette canvas by stamping a white copy around a circle so
 * die-cut photo stickers get a smooth, solid white Cricut vinyl border.
 */
function buildDilatedSilhouette(
  sourceCanvas: HTMLCanvasElement,
  radiusPx: number,
  fillStyle: string,
): HTMLCanvasElement {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;

  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = w;
  maskCanvas.height = h;
  const mCtx = maskCanvas.getContext('2d');
  if (!mCtx) return sourceCanvas;
  mCtx.drawImage(sourceCanvas, 0, 0);
  mCtx.globalCompositeOperation = 'source-in';
  mCtx.fillStyle = fillStyle;
  mCtx.fillRect(0, 0, w, h);
  mCtx.globalCompositeOperation = 'source-over';

  if (radiusPx <= 0.5) return maskCanvas;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const oCtx = outCanvas.getContext('2d');
  if (!oCtx) return maskCanvas;

  const ringStep = Math.max(2, Math.floor(radiusPx / 4));
  const angleSteps = radiusPx > 28 ? 40 : 28;
  for (let r = radiusPx; r >= 1; r -= ringStep) {
    for (let i = 0; i < angleSteps; i++) {
      const a = (i / angleSteps) * Math.PI * 2;
      oCtx.drawImage(maskCanvas, Math.cos(a) * r, Math.sin(a) * r);
    }
  }
  oCtx.drawImage(maskCanvas, 0, 0);

  oCtx.globalCompositeOperation = 'source-in';
  oCtx.fillStyle = fillStyle;
  oCtx.fillRect(0, 0, w, h);
  oCtx.globalCompositeOperation = 'source-over';

  return outCanvas;
}

export interface RenderPhotoStickerOptions {
  /** Target rendered pixel width (e.g. 640 for crisp preview, or inches * 300 for export). */
  targetWidthPx: number;
  /** Target rendered pixel height. */
  targetHeightPx: number;
  /** Physical width in mm (used to scale the white vinyl border proportionally). */
  widthMm: number;
  /** Whether to draw a subtle outer hairline cut guide around the white border. */
  drawHairlineGuide?: boolean;
  /** Whether to compute contour points for SVG vector cut lines. */
  includeContour?: boolean;
}

/**
 * Renders a loaded photo into a high-resolution, print-ready transparent PNG
 * sticker canvas with optional background removal, shape clipping, color tuning,
 * crop/pan/zoom/rotate, and smooth white die-cut vinyl border.
 */
export function renderPhotoSticker(
  source: LoadedPhotoSource,
  settings: PhotoStickerSettings,
  options: RenderPhotoStickerOptions,
): RenderedStickerResult {
  const maxDim = 2400; // safe browser canvas limit while supporting 8" @ 300 DPI
  const scaleGuard = Math.min(1, maxDim / Math.max(options.targetWidthPx, options.targetHeightPx, 1));
  const widthPx = Math.max(64, Math.round(options.targetWidthPx * scaleGuard));
  const heightPx = Math.max(64, Math.round(options.targetHeightPx * scaleGuard));

  const pxPerMm = widthPx / Math.max(10, options.widthMm);
  const borderPx = Math.max(0, Math.min(Math.min(widthPx, heightPx) * 0.16, settings.borderSizeMm * pxPerMm));
  const hairlinePx = options.drawHairlineGuide && settings.showCutLine ? Math.max(1.2, pxPerMm * 0.22) : 0;
  const edgePad = Math.max(2, Math.ceil(hairlinePx + 2));

  const innerX = edgePad + borderPx;
  const innerY = edgePad + borderPx;
  const innerW = Math.max(16, widthPx - (edgePad + borderPx) * 2);
  const innerH = Math.max(16, heightPx - (edgePad + borderPx) * 2);

  // Layer 1: Draw transformed photo into inner canvas
  const photoCanvas = document.createElement('canvas');
  photoCanvas.width = widthPx;
  photoCanvas.height = heightPx;
  const pCtx = photoCanvas.getContext('2d');
  if (!pCtx) {
    throw new Error('Could not initialize 2D canvas context.');
  }

  pCtx.save();
  pCtx.filter = `brightness(${settings.brightness}%) contrast(${settings.contrast}%) saturate(${settings.saturation}%)`;
  const cx = innerX + innerW / 2;
  const cy = innerY + innerH / 2;
  pCtx.translate(cx, cy);
  pCtx.rotate((settings.rotationDeg * Math.PI) / 180);

  // Cover-fit image inside inner artwork box, scaled by user zoom and shifted by pan
  const coverScale = Math.max(innerW / source.naturalWidth, innerH / source.naturalHeight);
  const containScale = Math.min(innerW / source.naturalWidth, innerH / source.naturalHeight);
  const baseScale = settings.shape === 'diecut' && settings.removeBackground ? containScale : coverScale;
  const drawW = source.naturalWidth * baseScale * settings.zoom;
  const drawH = source.naturalHeight * baseScale * settings.zoom;
  const maxPanX = Math.max(innerW * 0.45, Math.abs(drawW - innerW) / 2 + innerW * 0.25);
  const maxPanY = Math.max(innerH * 0.45, Math.abs(drawH - innerH) / 2 + innerH * 0.25);
  const offsetX = settings.panX * maxPanX;
  const offsetY = settings.panY * maxPanY;

  pCtx.drawImage(
    source.image,
    -drawW / 2 + offsetX,
    -drawH / 2 + offsetY,
    drawW,
    drawH,
  );
  pCtx.restore();

  // Optional background removal (auto-run on diecut or whenever toggled on)
  if (settings.removeBackground) {
    const targetHex = settings.bgColorHex || source.sampledCornerHex;
    // Run knockout inside a tight buffer matching the photo area so border padding isn't confused
    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = Math.round(innerW);
    cropCanvas.height = Math.round(innerH);
    const cCtx = cropCanvas.getContext('2d');
    if (cCtx) {
      cCtx.drawImage(photoCanvas, innerX, innerY, innerW, innerH, 0, 0, cropCanvas.width, cropCanvas.height);
      knockOutExteriorBackground(
        cCtx,
        cropCanvas.width,
        cropCanvas.height,
        hexToRgb(targetHex),
        settings.bgTolerance,
      );
      pCtx.clearRect(0, 0, widthPx, heightPx);
      pCtx.drawImage(cropCanvas, innerX, innerY, innerW, innerH);
    }
  } else if (settings.shape === 'diecut') {
    // Still clip photo to inner box cleanly when bg removal is off
    const masked = document.createElement('canvas');
    masked.width = widthPx;
    masked.height = heightPx;
    const mCtx = masked.getContext('2d');
    if (mCtx) {
      mCtx.drawImage(photoCanvas, innerX, innerY, innerW, innerH, innerX, innerY, innerW, innerH);
      pCtx.clearRect(0, 0, widthPx, heightPx);
      pCtx.drawImage(masked, 0, 0);
    }
  }

  // Layer 2: Compose final sticker (white vinyl offset border + optional hairline + photo artwork)
  const finalCanvas = document.createElement('canvas');
  finalCanvas.width = widthPx;
  finalCanvas.height = heightPx;
  const fCtx = finalCanvas.getContext('2d');
  if (!fCtx) {
    throw new Error('Could not initialize output sticker canvas.');
  }

  if (settings.shape === 'diecut') {
    if (hairlinePx > 0) {
      const edgeSil = buildDilatedSilhouette(photoCanvas, borderPx + hairlinePx, '#b8bcc6');
      fCtx.drawImage(edgeSil, 0, 0);
    }
    if (borderPx > 0.5) {
      const whiteSil = buildDilatedSilhouette(photoCanvas, borderPx, '#ffffff');
      fCtx.drawImage(whiteSil, 0, 0);
    }
    fCtx.drawImage(photoCanvas, 0, 0);
  } else {
    // Crisp analytical shape border + clipped photo inside
    const outerX = edgePad;
    const outerY = edgePad;
    const outerW = widthPx - edgePad * 2;
    const outerH = heightPx - edgePad * 2;

    if (hairlinePx > 0) {
      fCtx.save();
      traceShapePath(fCtx, settings.shape, outerX - hairlinePx * 0.5, outerY - hairlinePx * 0.5, outerW + hairlinePx, outerH + hairlinePx);
      fCtx.fillStyle = '#b8bcc6';
      fCtx.fill();
      fCtx.restore();
    }

    // Solid white vinyl backing shape
    fCtx.save();
    traceShapePath(fCtx, settings.shape, outerX, outerY, outerW, outerH);
    fCtx.fillStyle = '#ffffff';
    fCtx.fill();
    fCtx.restore();

    // Clip inner artwork window (leaves exact white vinyl border around the photo)
    fCtx.save();
    traceShapePath(fCtx, settings.shape, innerX, innerY, innerW, innerH);
    fCtx.clip();
    fCtx.drawImage(photoCanvas, 0, 0);
    fCtx.restore();
  }

  const cutContourNormalized = options.includeContour
    ? extractAlphaContourNormalized(finalCanvas, 96)
    : [];

  return {
    canvas: finalCanvas,
    dataUrl: finalCanvas.toDataURL('image/png'),
    widthPx,
    heightPx,
    aspectRatio: widthPx / Math.max(1, heightPx),
    cutContourNormalized,
    hasTransparency: settings.shape !== 'rounded_rect' || borderPx > 0 || edgePad > 0 || settings.removeBackground,
  };
}
