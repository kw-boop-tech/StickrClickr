/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { jsPDF } from 'jspdf';
import {
  buildGeometricCutSvgPath,
  PhotoCutShape,
  RenderedStickerResult,
} from './photoStickerProcessor';

export type CricutMachineId = 'maker4' | 'maker5';
export type CricutPaperSizeId = 'letter' | 'a4' | 'legal' | 'tabloid' | 'a3';
export type SizeUnit = 'in' | 'mm';

export interface CricutMachineProfile {
  id: CricutMachineId;
  label: string;
  shortLabel: string;
  badgeText: string;
  supportedPapers: CricutPaperSizeId[];
  description: string;
}

export interface CricutPaperBaseSpec {
  id: CricutPaperSizeId;
  label: string;
  shortLabel: string;
  widthMm: number;
  heightMm: number;
  widthIn: number;
  heightIn: number;
  requiresLargeMat?: boolean;
  jsPdfFormat: 'letter' | 'a4' | 'legal' | 'tabloid' | 'a3';
}

export interface CricutPaperPreset extends CricutPaperBaseSpec {
  /** Machine-specific Print Then Cut safe maximum artwork box. */
  ptcMaxWidthMm: number;
  ptcMaxHeightMm: number;
  ptcMaxWidthIn: number;
  ptcMaxHeightIn: number;
  /** Printable registration margin offset from paper edge (mm). */
  ptcMarginXMm: number;
  ptcMarginYMm: number;
}

export const MM_PER_INCH = 25.4;

export const CRICUT_MACHINES: Record<CricutMachineId, CricutMachineProfile> = {
  maker4: {
    id: 'maker4',
    label: 'Cricut Maker 4',
    shortLabel: 'MAKER 4',
    badgeText: 'PTC STANDARD',
    supportedPapers: ['letter', 'a4'],
    description: 'Standard Print Then Cut safe bounds (6.75″ × 9.25″ on US Letter).',
  },
  maker5: {
    id: 'maker5',
    label: 'Cricut Maker 5',
    shortLabel: 'MAKER 5',
    badgeText: 'PTC EXPANDED',
    supportedPapers: ['letter', 'a4', 'legal', 'tabloid', 'a3'],
    description: 'Expanded sensor-boundary Print Then Cut (up to 9.94″ × 15.94″ on Tabloid / 10.64″ × 15.44″ on A3).',
  },
};

export const CRICUT_PAPER_BASES: Record<CricutPaperSizeId, CricutPaperBaseSpec> = {
  letter: {
    id: 'letter',
    label: 'US Letter (8.5 × 11 in)',
    shortLabel: 'LETTER',
    widthMm: 215.9,
    heightMm: 279.4,
    widthIn: 8.5,
    heightIn: 11,
    jsPdfFormat: 'letter',
  },
  a4: {
    id: 'a4',
    label: 'A4 (210 × 297 mm)',
    shortLabel: 'A4',
    widthMm: 210,
    heightMm: 297,
    widthIn: 8.27,
    heightIn: 11.69,
    jsPdfFormat: 'a4',
  },
  legal: {
    id: 'legal',
    label: 'US Legal (8.5 × 14 in)',
    shortLabel: 'LEGAL',
    widthMm: 215.9,
    heightMm: 355.6,
    widthIn: 8.5,
    heightIn: 14,
    requiresLargeMat: true,
    jsPdfFormat: 'legal',
  },
  tabloid: {
    id: 'tabloid',
    label: 'Tabloid (11 × 17 in)',
    shortLabel: 'TABLOID',
    widthMm: 279.4,
    heightMm: 431.8,
    widthIn: 11,
    heightIn: 17,
    requiresLargeMat: true,
    jsPdfFormat: 'tabloid',
  },
  a3: {
    id: 'a3',
    label: 'A3 (297 × 420 mm)',
    shortLabel: 'A3',
    widthMm: 297,
    heightMm: 420,
    widthIn: 11.69,
    heightIn: 16.54,
    requiresLargeMat: true,
    jsPdfFormat: 'a3',
  },
};

const PTC_BOUNDS_IN: Record<CricutMachineId, Partial<Record<CricutPaperSizeId, [number, number]>>> = {
  // Maker 4: universal standard Print Then Cut safe limits
  maker4: {
    letter: [6.75, 9.25],
    a4: [6.5, 9.75],
  },
  // Maker 5: expanded optical registration boundary Print Then Cut specs
  maker5: {
    letter: [7.44, 9.94],
    a4: [7.2, 10.62],
    legal: [7.44, 12.94],
    tabloid: [9.94, 15.94],
    a3: [10.64, 15.44],
  },
};

export function getPaperPresetForMachine(
  machineId: CricutMachineId,
  paperId: CricutPaperSizeId,
): CricutPaperPreset {
  const safePaperId = CRICUT_MACHINES[machineId].supportedPapers.includes(paperId)
    ? paperId
    : 'letter';
  const base = CRICUT_PAPER_BASES[safePaperId];
  const [maxWIn, maxHIn] =
    PTC_BOUNDS_IN[machineId][safePaperId] ??
    PTC_BOUNDS_IN.maker4[safePaperId] ??
    [6.75, 9.25];
  const ptcMaxWidthMm = maxWIn * MM_PER_INCH;
  const ptcMaxHeightMm = maxHIn * MM_PER_INCH;

  return {
    ...base,
    ptcMaxWidthIn: maxWIn,
    ptcMaxHeightIn: maxHIn,
    ptcMaxWidthMm,
    ptcMaxHeightMm,
    ptcMarginXMm: Math.max(0, (base.widthMm - ptcMaxWidthMm) / 2),
    ptcMarginYMm: Math.max(0, (base.heightMm - ptcMaxHeightMm) / 2),
  };
}

export function mmToIn(mm: number): number {
  return mm / MM_PER_INCH;
}

export function inToMm(inches: number): number {
  return inches * MM_PER_INCH;
}

export function formatDim(mm: number, unit: SizeUnit): string {
  if (unit === 'in') {
    return `${mmToIn(mm).toFixed(2)}"`;
  }
  return `${Math.round(mm * 10) / 10} mm`;
}

export function sanitizeFilenameBase(title?: string): string {
  const clean = (title || 'cricut-sticker')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || 'cricut-sticker';
}

export function computeEffectiveDpi(
  sourceWidthPx: number,
  sourceHeightPx: number,
  targetWidthMm: number,
  targetHeightMm: number,
): number {
  const wIn = Math.max(0.1, mmToIn(targetWidthMm));
  const hIn = Math.max(0.1, mmToIn(targetHeightMm));
  return Math.round(Math.min(sourceWidthPx / wIn, sourceHeightPx / hIn));
}

export interface CricutSheetLayoutItem {
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

export interface CricutSheetPlan {
  machine: CricutMachineProfile;
  paper: CricutPaperPreset;
  items: CricutSheetLayoutItem[];
  maxFitCount: number;
  fitsSingleSticker: boolean;
}

/**
 * Computes exact sticker placement coordinates strictly inside the selected
 * Cricut machine's Print Then Cut safe zone (centered on the chosen sheet).
 */
export function buildCricutSheetPlan(
  machineId: CricutMachineId,
  paperId: CricutPaperSizeId,
  stickerWidthMm: number,
  stickerHeightMm: number,
  copies: number, // 0 or negative means "auto-fill"
  gapMm = 4,
): CricutSheetPlan {
  const machine = CRICUT_MACHINES[machineId];
  const paper = getPaperPresetForMachine(machineId, paperId);
  // 2 mm inner cushion protects hard-edged rectangles from overlapping corner registration marks
  const safeX = paper.ptcMarginXMm + 2;
  const safeY = paper.ptcMarginYMm + 2;
  const safeW = paper.ptcMaxWidthMm - 4;
  const safeH = paper.ptcMaxHeightMm - 4;

  const fitsSingleSticker = stickerWidthMm <= safeW + 0.5 && stickerHeightMm <= safeH + 0.5;
  if (!fitsSingleSticker) {
    return {
      machine,
      paper,
      items: [],
      maxFitCount: 0,
      fitsSingleSticker: false,
    };
  }

  const cols = Math.max(1, Math.floor((safeW + gapMm) / (stickerWidthMm + gapMm)));
  const rows = Math.max(1, Math.floor((safeH + gapMm) / (stickerHeightMm + gapMm)));
  const maxFitCount = cols * rows;
  const desiredCount = copies <= 0 ? maxFitCount : Math.min(copies, maxFitCount);

  const usedRows = Math.ceil(desiredCount / cols);
  const gridTotalH = usedRows * stickerHeightMm + (usedRows - 1) * gapMm;
  const startY = safeY + (safeH - gridTotalH) / 2;

  const items: CricutSheetLayoutItem[] = [];
  for (let i = 0; i < desiredCount; i++) {
    const row = Math.floor(i / cols);
    const col = i % cols;
    const rowItemCount = row === usedRows - 1 ? desiredCount - row * cols : cols;
    const rowTotalW = rowItemCount * stickerWidthMm + (rowItemCount - 1) * gapMm;
    const startX = safeX + (safeW - rowTotalW) / 2;
    items.push({
      xMm: startX + col * (stickerWidthMm + gapMm),
      yMm: startY + row * (stickerHeightMm + gapMm),
      widthMm: stickerWidthMm,
      heightMm: stickerHeightMm,
    });
  }

  return {
    machine,
    paper,
    items,
    maxFitCount,
    fitsSingleSticker: true,
  };
}

// CRC32 lookup table for injecting a standards-compliant PNG pHYs chunk (DPI metadata).
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Injects or replaces the PNG `pHYs` chunk so desktop/print apps and Cricut Design Space
 * read the exact physical print resolution (default 300 DPI = 11811 pixels/meter).
 */
function injectPngDpi(pngBytes: Uint8Array, dpi: number): Uint8Array {
  const PNG_SIG_LEN = 8;
  if (
    pngBytes.length < 24 ||
    pngBytes[0] !== 0x89 ||
    pngBytes[1] !== 0x50 ||
    pngBytes[2] !== 0x4e ||
    pngBytes[3] !== 0x47
  ) {
    return pngBytes;
  }

  const pixelsPerMeter = Math.round(dpi / 0.0254);

  const physChunk = new Uint8Array(4 + 4 + 9 + 4);
  const physView = new DataView(physChunk.buffer);
  physView.setUint32(0, 9, false);
  physChunk[4] = 0x70; // p
  physChunk[5] = 0x48; // H
  physChunk[6] = 0x59; // Y
  physChunk[7] = 0x73; // s
  physView.setUint32(8, pixelsPerMeter, false);
  physView.setUint32(12, pixelsPerMeter, false);
  physChunk[16] = 1; // meters
  const crcVal = crc32(physChunk.subarray(4, 17));
  physView.setUint32(17, crcVal, false);

  const outParts: Uint8Array[] = [pngBytes.subarray(0, PNG_SIG_LEN)];
  let offset = PNG_SIG_LEN;
  let inserted = false;

  while (offset + 8 <= pngBytes.length) {
    const view = new DataView(pngBytes.buffer, pngBytes.byteOffset + offset, 8);
    const length = view.getUint32(0, false);
    const chunkEnd = offset + 12 + length;
    if (chunkEnd > pngBytes.length) break;

    const type =
      String.fromCharCode(pngBytes[offset + 4]) +
      String.fromCharCode(pngBytes[offset + 5]) +
      String.fromCharCode(pngBytes[offset + 6]) +
      String.fromCharCode(pngBytes[offset + 7]);

    if (type !== 'pHYs') {
      outParts.push(pngBytes.subarray(offset, chunkEnd));
      if (type === 'IHDR' && !inserted) {
        outParts.push(physChunk);
        inserted = true;
      }
    }
    offset = chunkEnd;
  }

  const totalLen = outParts.reduce((acc, part) => acc + part.length, 0);
  const merged = new Uint8Array(totalLen);
  let writePos = 0;
  for (const part of outParts) {
    merged.set(part, writePos);
    writePos += part.length;
  }
  return merged;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1800);
}

/**
 * Downloads the processed sticker as a transparent 300 DPI PNG with exact embedded
 * physical print dimensions (`pHYs` chunk) ready for Cricut Maker 4 & Maker 5 upload.
 */
export async function downloadCricutPng(
  rendered: RenderedStickerResult,
  options: {
    title: string;
    machineId?: CricutMachineId;
    widthMm: number;
    heightMm: number;
    dpi?: number;
  },
): Promise<void> {
  const dpi = options.dpi ?? 300;
  const machineId = options.machineId ?? 'maker5';
  const blob = await new Promise<Blob | null>((resolve) =>
    rendered.canvas.toBlob((b) => resolve(b), 'image/png'),
  );
  if (!blob) {
    throw new Error('Could not encode PNG download.');
  }
  const rawBytes = new Uint8Array(await blob.arrayBuffer());
  const withDpiBytes = injectPngDpi(rawBytes, dpi);
  const copy = new Uint8Array(withDpiBytes.length);
  copy.set(withDpiBytes);
  const taggedBlob = new Blob([copy.buffer], { type: 'image/png' });

  const wIn = mmToIn(options.widthMm).toFixed(2).replace('.', 'p');
  const hIn = mmToIn(options.heightMm).toFixed(2).replace('.', 'p');
  const filename = `${sanitizeFilenameBase(options.title)}-${machineId}-${wIn}x${hIn}in-${dpi}dpi.png`;
  triggerBlobDownload(taggedBlob, filename);
}

/**
 * Builds a Cricut Design Space compatible SVG (Maker 4 & Maker 5) with exact physical
 * dimensions in inches, embedded high-res PNG artwork, and an optional separate vector
 * cut-contour layer.
 */
export function buildCricutSvg(
  rendered: RenderedStickerResult,
  options: {
    title: string;
    shape: PhotoCutShape;
    widthMm: number;
    heightMm: number;
    includeCutPath?: boolean;
  },
): string {
  const widthIn = mmToIn(options.widthMm);
  const heightIn = mmToIn(options.heightMm);
  const vbW = 1000;
  const vbH = Math.max(100, Math.round((heightIn / Math.max(0.1, widthIn)) * 1000));
  const safeTitle = options.title.replace(/[<>&"']/g, '');

  let cutPathD = '';
  if (options.shape === 'diecut' && rendered.cutContourNormalized.length >= 3) {
    const pts = rendered.cutContourNormalized.map(
      (pt) => `${(pt.x * vbW).toFixed(2)} ${(pt.y * vbH).toFixed(2)}`,
    );
    cutPathD = `M ${pts.join(' L ')} Z`;
  } else if (options.shape !== 'diecut') {
    const padX = vbW * 0.008;
    const padY = vbH * 0.008;
    cutPathD = buildGeometricCutSvgPath(options.shape, padX, padY, vbW - padX * 2, vbH - padY * 2);
  } else {
    cutPathD = `M 2 2 L ${vbW - 2} 2 L ${vbW - 2} ${vbH - 2} L 2 ${vbH - 2} Z`;
  }

  const cutLayer = options.includeCutPath
    ? `\n  <g id="cricut_cut_contour">\n    <path d="${cutPathD}" fill="none" stroke="#111111" stroke-width="2" stroke-linejoin="round" />\n  </g>`
    : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
  width="${widthIn.toFixed(3)}in" height="${heightIn.toFixed(3)}in" viewBox="0 0 ${vbW} ${vbH}">
  <title>${safeTitle} (${widthIn.toFixed(2)} x ${heightIn.toFixed(2)} in)</title>
  <g id="printable_artwork">
    <image href="${rendered.dataUrl}" xlink:href="${rendered.dataUrl}" x="0" y="0" width="${vbW}" height="${vbH}" preserveAspectRatio="xMidYMid meet" />
  </g>${cutLayer}
</svg>`;
}

export function downloadCricutSvg(
  rendered: RenderedStickerResult,
  options: {
    title: string;
    machineId?: CricutMachineId;
    shape: PhotoCutShape;
    widthMm: number;
    heightMm: number;
    includeCutPath?: boolean;
  },
): void {
  const machineId = options.machineId ?? 'maker5';
  const svg = buildCricutSvg(rendered, options);
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const wIn = mmToIn(options.widthMm).toFixed(2).replace('.', 'p');
  const hIn = mmToIn(options.heightMm).toFixed(2).replace('.', 'p');
  const filename = `${sanitizeFilenameBase(options.title)}-${machineId}-${wIn}x${hIn}in.svg`;
  triggerBlobDownload(blob, filename);
}

/**
 * Exports a Cricut Maker 4 or Maker 5 Print-Then-Cut ready PDF sheet at exact 1:1
 * physical dimensions, supporting US Letter, A4, US Legal, Tabloid (11×17), and A3.
 */
export function exportCricutPhotoSheetPdf(
  rendered: RenderedStickerResult,
  options: {
    title: string;
    machineId: CricutMachineId;
    paperId: CricutPaperSizeId;
    widthMm: number;
    heightMm: number;
    copies: number;
    gapMm?: number;
    includeCutGuides?: boolean;
    includeSafeAreaBox?: boolean;
  },
): CricutSheetPlan {
  const gapMm = options.gapMm ?? 4;
  const plan = buildCricutSheetPlan(
    options.machineId,
    options.paperId,
    options.widthMm,
    options.heightMm,
    options.copies,
    gapMm,
  );
  const { paper, machine } = plan;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: paper.jsPdfFormat,
    compress: true,
  });

  // Compact header placed above the Cricut PTC safe box
  doc.setFont('courier', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(20, 20, 20);
  doc.text(`STICKER CLICKER // ${machine.label.toUpperCase()} PRINT THEN CUT`, 10, 7.5);

  doc.setFont('courier', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(85, 85, 92);
  const wIn = mmToIn(options.widthMm).toFixed(2);
  const hIn = mmToIn(options.heightMm).toFixed(2);
  doc.text(
    `${paper.label.toUpperCase()} · ${plan.items.length}× @ ${wIn}×${hIn} in (${Math.round(options.widthMm)}×${Math.round(options.heightMm)} mm) · 100% ACTUAL SIZE`,
    10,
    11.2,
  );

  // 1-inch (25.4 mm) real-scale calibration bar on top right
  const rEndX = paper.widthMm - 10;
  const rStartX = rEndX - MM_PER_INCH;
  const rY = 7.5;
  doc.setDrawColor(25, 25, 30);
  doc.setLineWidth(0.3);
  doc.line(rStartX, rY, rEndX, rY);
  doc.line(rStartX, rY - 1.6, rStartX, rY + 1.6);
  doc.line(rStartX + MM_PER_INCH / 2, rY - 1.1, rStartX + MM_PER_INCH / 2, rY + 1.1);
  doc.line(rEndX, rY - 1.6, rEndX, rY + 1.6);
  doc.setFontSize(6);
  doc.text('1 in / 25.4 mm SCALE', rStartX - 2, rY + 3.6);

  // Optional Cricut Print Then Cut safe boundary frame
  if (options.includeSafeAreaBox ?? true) {
    doc.setDrawColor(135, 170, 70);
    doc.setLineWidth(0.25);
    doc.setLineDashPattern([2, 2], 0);
    doc.rect(paper.ptcMarginXMm, paper.ptcMarginYMm, paper.ptcMaxWidthMm, paper.ptcMaxHeightMm);
    doc.setLineDashPattern([], 0);
    doc.setFontSize(5.8);
    doc.setTextColor(105, 128, 65);
    const labelY = Math.max(12.8, paper.ptcMarginYMm - 0.9);
    doc.text(
      `${machine.shortLabel} PTC SAFE ZONE (${paper.ptcMaxWidthIn}" × ${paper.ptcMaxHeightIn}")`,
      paper.ptcMarginXMm + 0.8,
      labelY,
    );
  }

  // Draw all sticker copies at exact millimeter sizes
  for (const item of plan.items) {
    if (options.includeCutGuides ?? true) {
      doc.setDrawColor(190, 190, 198);
      doc.setLineWidth(0.18);
      doc.setLineDashPattern([1.2, 1.2], 0);
      doc.rect(item.xMm, item.yMm, item.widthMm, item.heightMm);
      doc.setLineDashPattern([], 0);
    }

    doc.addImage(
      rendered.dataUrl,
      'PNG',
      item.xMm,
      item.yMm,
      item.widthMm,
      item.heightMm,
      undefined,
      'FAST',
    );
  }

  // Footer note
  doc.setFont('courier', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(110, 110, 118);
  const matNote = paper.requiresLargeMat ? '  ·  USE 12×24 in CUTTING MAT.' : '';
  doc.text(
    `PRINT AT 100% (ACTUAL SIZE) — DO NOT "SCALE TO FIT". FOR DESIGN SPACE, UPLOAD THE 300 DPI PNG OR SVG.${matNote}`,
    10,
    paper.heightMm - 5.5,
  );

  const fileSlug = `${sanitizeFilenameBase(options.title)}-cricut-${machine.id}-${paper.id}-${wIn.replace('.', 'p')}x${hIn.replace('.', 'p')}in.pdf`;
  doc.save(fileSlug);
  return plan;
}
