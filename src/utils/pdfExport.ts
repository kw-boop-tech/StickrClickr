/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { jsPDF } from 'jspdf';
import { OBJECT_SPECS, PlacedSticker, TargetObjectId } from '../types/sticker';
import {
  CRICUT_MACHINES,
  CricutMachineId,
  CricutPaperSizeId,
  getPaperPresetForMachine,
  MM_PER_INCH,
} from './cricutExport';

export type PrintSheetMode = 'a4' | 'cricut_maker4' | 'cricut_maker5';

export interface PackedStickerPlacement {
  sticker: PlacedSticker;
  page: number;
  xMm: number;
  yMm: number;
  sizeMm: number;
}

export interface A4SheetPlan {
  pageCount: number;
  placements: PackedStickerPlacement[];
  sheetWidthMm: number;
  sheetHeightMm: number;
  paperId: CricutPaperSizeId;
  safeBox: {
    xMm: number;
    yMm: number;
    widthMm: number;
    heightMm: number;
    label: string;
  } | null;
}

export const A4_WIDTH_MM = 210;
export const A4_HEIGHT_MM = 297;
const MARGIN_MM = 14;
const HEADER_HEIGHT_MM = 24;
const FOOTER_HEIGHT_MM = 12;
const GAP_MM = 8;
const LABEL_SPACE_MM = 6;

/**
 * Distributes placed stickers across A4 or Cricut Maker 4 / Maker 5 Print Then Cut sheets
 * at their exact real-world millimeter sizes using shelf packing.
 */
export function buildA4SheetPlan(
  stickers: PlacedSticker[],
  options: {
    mode?: PrintSheetMode;
    cricutPaperId?: CricutPaperSizeId;
  } = {},
): A4SheetPlan {
  const mode = options.mode ?? 'a4';
  const isCricut = mode === 'cricut_maker4' || mode === 'cricut_maker5';
  const machineId: CricutMachineId = mode === 'cricut_maker5' ? 'maker5' : 'maker4';
  const paperId: CricutPaperSizeId = options.cricutPaperId ?? (isCricut ? 'letter' : 'a4');

  const preset = isCricut ? getPaperPresetForMachine(machineId, paperId) : null;
  const sheetWidthMm = preset ? preset.widthMm : A4_WIDTH_MM;
  const sheetHeightMm = preset ? preset.heightMm : A4_HEIGHT_MM;

  const safeBox = preset
    ? {
        xMm: preset.ptcMarginXMm,
        yMm: preset.ptcMarginYMm,
        widthMm: preset.ptcMaxWidthMm,
        heightMm: preset.ptcMaxHeightMm,
        label: `${CRICUT_MACHINES[machineId].shortLabel} PTC SAFE (${preset.ptcMaxWidthIn}" × ${preset.ptcMaxHeightIn}")`,
      }
    : null;

  if (stickers.length === 0) {
    return {
      pageCount: 1,
      placements: [],
      sheetWidthMm,
      sheetHeightMm,
      paperId,
      safeBox,
    };
  }

  // Sort tallest-first for tidy shelf packing
  const sorted = [...stickers].sort((a, b) => b.sizeMm - a.sizeMm);
  const minX = preset ? preset.ptcMarginXMm + 2 : MARGIN_MM;
  const minY = preset ? Math.max(preset.ptcMarginYMm + 2, 16) : MARGIN_MM + HEADER_HEIGHT_MM;
  const maxContentX = preset ? preset.ptcMarginXMm + preset.ptcMaxWidthMm - 2 : sheetWidthMm - MARGIN_MM;
  const maxContentY = preset ? preset.ptcMarginYMm + preset.ptcMaxHeightMm - 2 : sheetHeightMm - MARGIN_MM - FOOTER_HEIGHT_MM;
  const gap = preset ? 5 : GAP_MM;

  const placements: PackedStickerPlacement[] = [];
  let page = 1;
  let cursorX = minX;
  let cursorY = minY;
  let rowHeight = 0;

  for (const sticker of sorted) {
    const maxStickerWidth = Math.max(12, maxContentX - minX);
    const size = Math.min(Math.max(sticker.sizeMm, 12), maxStickerWidth);

    if (cursorX + size > maxContentX) {
      cursorX = minX;
      cursorY += rowHeight + LABEL_SPACE_MM + gap;
      rowHeight = 0;
    }

    if (cursorY + size + LABEL_SPACE_MM > maxContentY) {
      page += 1;
      cursorX = minX;
      cursorY = minY;
      rowHeight = 0;
    }

    placements.push({
      sticker,
      page,
      xMm: cursorX,
      yMm: cursorY,
      sizeMm: size,
    });

    cursorX += size + gap;
    if (size > rowHeight) {
      rowHeight = size;
    }
  }

  return {
    pageCount: page,
    placements,
    sheetWidthMm,
    sheetHeightMm,
    paperId,
    safeBox,
  };
}

export function exportStickersToA4Pdf(
  stickers: PlacedSticker[],
  activeObjectId: TargetObjectId,
  options: {
    includeCutGuides?: boolean;
    mode?: PrintSheetMode;
    cricutPaperId?: CricutPaperSizeId;
  } = {},
): void {
  const includeCutGuides = options.includeCutGuides ?? true;
  const mode = options.mode ?? 'a4';
  const plan = buildA4SheetPlan(stickers, {
    mode,
    cricutPaperId: options.cricutPaperId,
  });
  const spec = OBJECT_SPECS[activeObjectId];
  const isCricut = mode === 'cricut_maker4' || mode === 'cricut_maker5';
  const machineId: CricutMachineId = mode === 'cricut_maker5' ? 'maker5' : 'maker4';
  const preset = isCricut ? getPaperPresetForMachine(machineId, plan.paperId) : null;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: preset ? preset.jsPdfFormat : 'a4',
    compress: true,
  });

  for (let p = 1; p <= plan.pageCount; p++) {
    if (p > 1) {
      doc.addPage(preset ? preset.jsPdfFormat : 'a4', 'portrait');
    }

    // Header
    doc.setFont('courier', 'bold');
    doc.setFontSize(isCricut ? 9.5 : 13);
    doc.setTextColor(20, 20, 20);
    doc.text(
      isCricut
        ? `STICKER CLICKER // ${CRICUT_MACHINES[machineId].label.toUpperCase()} PRINT & CUT`
        : 'STICKER CLICKER // PRINT & CUT SHEET',
      isCricut ? 10 : MARGIN_MM,
      isCricut ? 8 : MARGIN_MM + 4,
    );

    doc.setFont('courier', 'normal');
    doc.setFontSize(isCricut ? 7.2 : 8.5);
    doc.setTextColor(90, 90, 95);
    const sheetLabel = preset ? preset.shortLabel : 'A4';
    doc.text(
      `TARGET: ${spec.label.toUpperCase()} (${spec.dimensionsLabel})  ·  ${stickers.length} STICKER${stickers.length === 1 ? '' : 'S'}  ·  ${sheetLabel} 1:1  ·  PAGE ${p}/${plan.pageCount}`,
      isCricut ? 10 : MARGIN_MM,
      isCricut ? 11.8 : MARGIN_MM + 10,
    );

    // Real-Scale Calibration Ruler (Top Right)
    const rulerLenMm = isCricut ? MM_PER_INCH : 50;
    const rulerEndX = plan.sheetWidthMm - (isCricut ? 10 : MARGIN_MM);
    const rulerStartX = rulerEndX - rulerLenMm;
    const rulerY = isCricut ? 8 : MARGIN_MM + 6;
    doc.setDrawColor(35, 35, 40);
    doc.setLineWidth(0.32);
    doc.line(rulerStartX, rulerY, rulerEndX, rulerY);
    if (isCricut) {
      doc.line(rulerStartX, rulerY - 1.8, rulerStartX, rulerY + 1.8);
      doc.line(rulerStartX + MM_PER_INCH / 2, rulerY - 1.2, rulerStartX + MM_PER_INCH / 2, rulerY + 1.2);
      doc.line(rulerEndX, rulerY - 1.8, rulerEndX, rulerY + 1.8);
      doc.setFontSize(6);
      doc.setTextColor(70, 70, 75);
      doc.text('1 in / 25.4 mm SCALE', rulerStartX - 1.5, rulerY + 3.8);
    } else {
      for (let mm = 0; mm <= 50; mm += 10) {
        const tx = rulerStartX + mm;
        const tickH = mm === 0 || mm === 50 ? 3 : 2;
        doc.line(tx, rulerY - tickH, tx, rulerY + tickH * 0.5);
      }
      doc.setFontSize(7);
      doc.setTextColor(70, 70, 75);
      doc.text('0', rulerStartX - 1, rulerY + 4.5);
      doc.text('50 mm SCALE CHECK', rulerEndX - 27, rulerY + 4.5);

      doc.setDrawColor(215, 215, 220);
      doc.setLineWidth(0.25);
      doc.line(MARGIN_MM, MARGIN_MM + 15.5, A4_WIDTH_MM - MARGIN_MM, MARGIN_MM + 15.5);
    }

    // Cricut Safe Area Guide
    if (plan.safeBox) {
      doc.setDrawColor(135, 170, 70);
      doc.setLineWidth(0.24);
      doc.setLineDashPattern([2, 2], 0);
      doc.rect(plan.safeBox.xMm, plan.safeBox.yMm, plan.safeBox.widthMm, plan.safeBox.heightMm);
      doc.setLineDashPattern([], 0);
      doc.setFontSize(5.8);
      doc.setTextColor(105, 128, 65);
      doc.text(plan.safeBox.label, plan.safeBox.xMm + 0.8, Math.max(13.2, plan.safeBox.yMm - 0.8));
    }

    const pageItems = plan.placements.filter((item) => item.page === p);

    for (const item of pageItems) {
      const { xMm, yMm, sizeMm, sticker } = item;

      if (includeCutGuides) {
        doc.setDrawColor(185, 185, 195);
        doc.setLineWidth(0.2);
        doc.setLineDashPattern([1.5, 1.5], 0);
        doc.rect(xMm, yMm, sizeMm, sizeMm);
        doc.setLineDashPattern([], 0);

        const tick = 2.2;
        doc.setDrawColor(90, 90, 100);
        doc.setLineWidth(0.25);
        doc.line(xMm - 1.5, yMm, xMm + tick, yMm);
        doc.line(xMm, yMm - 1.5, xMm, yMm + tick);
        doc.line(xMm + sizeMm - tick, yMm, xMm + sizeMm + 1.5, yMm);
        doc.line(xMm + sizeMm, yMm - 1.5, xMm + sizeMm, yMm + tick);
        doc.line(xMm - 1.5, yMm + sizeMm, xMm + tick, yMm + sizeMm);
        doc.line(xMm, yMm + sizeMm - tick, xMm, yMm + sizeMm + 1.5);
        doc.line(xMm + sizeMm - tick, yMm + sizeMm, xMm + sizeMm + 1.5, yMm + sizeMm);
        doc.line(xMm + sizeMm, yMm + sizeMm - tick, xMm + sizeMm, yMm + sizeMm + 1.5);
      }

      doc.addImage(sticker.dataUrl, 'PNG', xMm, yMm, sizeMm, sizeMm, undefined, 'FAST');

      doc.setFont('courier', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(95, 95, 105);
      const roundedMm = Math.round(sizeMm);
      const sizeIn = (sizeMm / MM_PER_INCH).toFixed(2);
      const label = isCricut ? `${sizeIn}" (${roundedMm}mm)` : `${roundedMm}×${roundedMm}mm`;
      doc.text(label, xMm, yMm + sizeMm + 3.6);
    }

    // Footer tip
    doc.setFont('courier', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(120, 120, 125);
    doc.text(
      preset?.requiresLargeMat
        ? 'PRINT AT 100% (ACTUAL SIZE) — USE 12×24 IN CRICUT CUTTING MAT.'
        : 'PRINT AT 100% (ACTUAL SIZE) — DO NOT SCALE TO FIT.',
      isCricut ? 10 : MARGIN_MM,
      plan.sheetHeightMm - (isCricut ? 5.5 : MARGIN_MM - 2),
    );
  }

  const modeSlug = isCricut ? `cricut-${machineId}-${plan.paperId}` : 'a4';
  doc.save(`${activeObjectId}-stickers-${modeSlug}.pdf`);
}
