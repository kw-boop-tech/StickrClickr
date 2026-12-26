/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import { OBJECT_SPECS, PlacedSticker, TargetObjectId } from '../types/sticker';
import {
  buildA4SheetPlan,
  exportStickersToA4Pdf,
  PrintSheetMode,
} from '../utils/pdfExport';
import {
  CRICUT_MACHINES,
  CRICUT_PAPER_BASES,
  CricutPaperSizeId,
} from '../utils/cricutExport';
import { asmrAudio } from '../utils/asmrAudio';

interface PrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeObjectId: TargetObjectId;
  placedStickers: PlacedSticker[];
}

export const PrintModal: React.FC<PrintModalProps> = ({
  isOpen,
  onClose,
  activeObjectId,
  placedStickers,
}) => {
  const [includeCutGuides, setIncludeCutGuides] = useState(true);
  const [scope, setScope] = useState<'current' | 'all'>('current');
  const [sheetMode, setSheetMode] = useState<PrintSheetMode>('a4');
  const [cricutPaperId, setCricutPaperId] = useState<CricutPaperSizeId>('letter');

  const stickersToExport = useMemo(() => {
    if (scope === 'all') return placedStickers;
    return placedStickers.filter((s) => s.objectId === activeObjectId);
  }, [placedStickers, activeObjectId, scope]);

  const activeMachineId = sheetMode === 'cricut_maker5' ? 'maker5' : 'maker4';
  const availablePapers = useMemo(
    () =>
      sheetMode === 'a4'
        ? (['a4'] as CricutPaperSizeId[])
        : CRICUT_MACHINES[activeMachineId].supportedPapers,
    [activeMachineId, sheetMode],
  );
  const effectivePaperId = availablePapers.includes(cricutPaperId) ? cricutPaperId : availablePapers[0];

  const plan = useMemo(
    () =>
      buildA4SheetPlan(stickersToExport, {
        mode: sheetMode,
        cricutPaperId: effectivePaperId,
      }),
    [effectivePaperId, sheetMode, stickersToExport],
  );

  if (!isOpen) return null;

  const spec = OBJECT_SPECS[activeObjectId];
  const pages = Array.from({ length: plan.pageCount }, (_, i) => i + 1);
  const paperLabel = CRICUT_PAPER_BASES[plan.paperId].shortLabel;
  const modeDisplay =
    sheetMode === 'a4'
      ? 'A4 (210 × 297 mm)'
      : sheetMode === 'cricut_maker4'
        ? `Cricut Maker 4 · ${paperLabel}`
        : `Cricut Maker 5 · ${paperLabel}`;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="print-modal-title"
    >
      <div className="w-full max-w-3xl max-h-[92dvh] border border-[#1A1A1A] bg-white flex flex-col">
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-[#1A1A1A] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="print-modal-title" className="text-base font-bold text-[#141414]">
              PRINT & CUT SHEET (1:1 REAL-LIFE SCALE)
            </h2>
            <p className="text-xs text-zinc-600">
              {spec.label} ({spec.dimensionsLabel}) · {stickersToExport.length} sticker
              {stickersToExport.length === 1 ? '' : 's'} · {plan.pageCount} page
              {plan.pageCount === 1 ? '' : 's'} · {modeDisplay}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              asmrAudio.playUiClick('soft');
              onClose();
            }}
            className="px-3 py-1 text-xs border border-[#1A1A1A] bg-white hover:bg-zinc-100 cursor-pointer whitespace-nowrap"
          >
            CLOSE
          </button>
        </div>

        {/* Options Bar */}
        <div className="px-5 py-2.5 border-b border-zinc-200 bg-[#fafafa] flex flex-col gap-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  asmrAudio.playUiClick('soft');
                  setScope('current');
                }}
                className={`px-2.5 py-1 border cursor-pointer whitespace-nowrap ${
                  scope === 'current'
                    ? 'border-[#1A1A1A] bg-[#141414] text-white'
                    : 'border-zinc-300 bg-white text-zinc-700 hover:border-[#1A1A1A]'
                }`}
              >
                {spec.label} Only ({placedStickers.filter((s) => s.objectId === activeObjectId).length})
              </button>
              <button
                type="button"
                onClick={() => {
                  asmrAudio.playUiClick('soft');
                  setScope('all');
                }}
                className={`px-2.5 py-1 border cursor-pointer whitespace-nowrap ${
                  scope === 'all'
                    ? 'border-[#1A1A1A] bg-[#141414] text-white'
                    : 'border-zinc-300 bg-white text-zinc-700 hover:border-[#1A1A1A]'
                }`}
              >
                All Objects ({placedStickers.length})
              </button>
            </div>

            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeCutGuides}
                onChange={(e) => {
                  asmrAudio.playUiClick('soft');
                  setIncludeCutGuides(e.target.checked);
                }}
                className="accent-[#141414]"
              />
              <span>Dashed cut guides & trim marks</span>
            </label>
          </div>

          {/* Printer / Cricut Target Mode */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-zinc-200">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-bold text-zinc-500 mr-1">FORMAT:</span>
              {([
                { id: 'a4', label: 'A4 STANDARD' },
                { id: 'cricut_maker4', label: 'CRICUT MAKER 4' },
                { id: 'cricut_maker5', label: 'CRICUT MAKER 5' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    asmrAudio.playUiClick('soft');
                    setSheetMode(opt.id);
                    if (opt.id !== 'a4' && !CRICUT_MACHINES[opt.id === 'cricut_maker5' ? 'maker5' : 'maker4'].supportedPapers.includes(cricutPaperId)) {
                      setCricutPaperId('letter');
                    }
                  }}
                  className={`px-2 py-0.5 text-[10.5px] border cursor-pointer whitespace-nowrap ${
                    sheetMode === opt.id
                      ? 'border-[#1A1A1A] bg-[#E7F8C8] font-bold text-[#141414]'
                      : 'border-zinc-300 bg-white text-zinc-700 hover:border-[#1A1A1A]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {sheetMode !== 'a4' && (
              <div className="flex flex-wrap items-center gap-1">
                {availablePapers.map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      asmrAudio.playUiClick('soft');
                      setCricutPaperId(id);
                    }}
                    className={`px-2 py-0.5 text-[10px] border cursor-pointer whitespace-nowrap ${
                      effectivePaperId === id
                        ? 'border-[#1A1A1A] bg-[#141414] text-white font-bold'
                        : 'border-zinc-300 bg-white text-zinc-700 hover:border-[#1A1A1A]'
                    }`}
                  >
                    {CRICUT_PAPER_BASES[id].shortLabel}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Sheet Preview Canvas */}
        <div className="flex-1 overflow-y-auto p-6 bg-zinc-100 flex flex-col items-center gap-6">
          {stickersToExport.length === 0 ? (
            <div className="w-full max-w-md border border-dashed border-zinc-400 bg-white p-8 text-center">
              <p className="text-sm font-semibold text-[#141414]">
                No stickers placed on {spec.label} yet
              </p>
              <p className="text-xs text-zinc-600 mt-1.5">
                Print a sticker on the left and drag it onto the 3D {spec.label.toLowerCase()} in
                the center to add it to your real-scale sheet.
              </p>
            </div>
          ) : (
            pages.map((pageNum) => {
              const items = plan.placements.filter((p) => p.page === pageNum);
              return (
                <div
                  key={pageNum}
                  className="relative bg-white border border-[#1A1A1A] shadow-sm w-full max-w-[440px]"
                  style={{ aspectRatio: `${plan.sheetWidthMm} / ${plan.sheetHeightMm}` }}
                >
                  {/* Sheet Header */}
                  <div
                    className="absolute text-[9px] text-[#141414] font-bold flex justify-between items-start"
                    style={{
                      left: `${(12 / plan.sheetWidthMm) * 100}%`,
                      right: `${(12 / plan.sheetWidthMm) * 100}%`,
                      top: `${(6 / plan.sheetHeightMm) * 100}%`,
                    }}
                  >
                    <div>
                      <div>
                        {sheetMode === 'a4'
                          ? 'STICKER CLICKER // PRINT & CUT'
                          : `STICKER CLICKER // ${CRICUT_MACHINES[activeMachineId].shortLabel}`}
                      </div>
                      <div className="font-normal text-[7.5px] text-zinc-500">
                        {spec.label.toUpperCase()} · {paperLabel} · PAGE {pageNum}/{plan.pageCount}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="border-b border-[#141414] w-16 h-2 ml-auto" />
                      <div className="font-normal text-[6.5px] text-zinc-500 mt-0.5">
                        {sheetMode === 'a4' ? '50 mm SCALE' : '1 in SCALE'}
                      </div>
                    </div>
                  </div>

                  {/* Cricut PTC Safe Zone */}
                  {plan.safeBox && (
                    <div
                      className="absolute border border-dashed border-[#6E9E1F] bg-[#E7F8C8]/15 pointer-events-none"
                      style={{
                        left: `${(plan.safeBox.xMm / plan.sheetWidthMm) * 100}%`,
                        top: `${(plan.safeBox.yMm / plan.sheetHeightMm) * 100}%`,
                        width: `${(plan.safeBox.widthMm / plan.sheetWidthMm) * 100}%`,
                        height: `${(plan.safeBox.heightMm / plan.sheetHeightMm) * 100}%`,
                      }}
                    >
                      <span className="absolute -top-3 left-0 text-[6.5px] font-bold text-[#4f7314] whitespace-nowrap">
                        {plan.safeBox.label}
                      </span>
                    </div>
                  )}

                  {/* Packed Stickers */}
                  {items.map((item) => (
                    <div
                      key={`${item.sticker.id}-${item.xMm}-${item.yMm}`}
                      className={`absolute flex items-center justify-center ${
                        includeCutGuides ? 'border border-dashed border-zinc-400' : ''
                      }`}
                      style={{
                        left: `${(item.xMm / plan.sheetWidthMm) * 100}%`,
                        top: `${(item.yMm / plan.sheetHeightMm) * 100}%`,
                        width: `${(item.sizeMm / plan.sheetWidthMm) * 100}%`,
                        height: `${(item.sizeMm / plan.sheetHeightMm) * 100}%`,
                      }}
                    >
                      <img
                        src={item.sticker.dataUrl}
                        alt={item.sticker.title}
                        className="w-full h-full object-contain"
                      />
                      <span className="absolute -bottom-3.5 left-0 text-[7px] text-zinc-500 tabular-nums whitespace-nowrap">
                        {Math.round(item.sizeMm)}mm
                      </span>
                    </div>
                  ))}
                </div>
              );
            })
          )}
        </div>

        {/* Footer Action */}
        <div className="px-4 sm:px-5 py-3 border-t border-[#1A1A1A] bg-white flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-zinc-500">
            Print PDF at 100% Actual Size for exact dimensions.
            {CRICUT_PAPER_BASES[plan.paperId].requiresLargeMat ? ' Use a 12×24″ Cricut mat.' : ''}
          </span>
          <button
            type="button"
            disabled={stickersToExport.length === 0}
            onClick={() => {
              asmrAudio.playUiClick('print');
              exportStickersToA4Pdf(stickersToExport, activeObjectId, {
                includeCutGuides,
                mode: sheetMode,
                cricutPaperId: effectivePaperId,
              });
              onClose();
            }}
            className="px-5 py-2 rounded-xl border border-[#1A1A1A] bg-[#9CE023] text-[#141414] text-xs font-bold tracking-wider hover:bg-[#8ed01b] disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            {sheetMode === 'a4'
              ? 'DOWNLOAD A4 PDF'
              : `DOWNLOAD ${CRICUT_MACHINES[activeMachineId].shortLabel} ${paperLabel} PDF`}
          </button>
        </div>
      </div>
    </div>
  );
};
