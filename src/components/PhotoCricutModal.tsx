/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_PHOTO_STICKER_SETTINGS,
  disposePhotoSource,
  LoadedPhotoSource,
  loadPhotoFile,
  PHOTO_SHAPE_OPTIONS,
  PhotoCutShape,
  PhotoStickerSettings,
  RenderedStickerResult,
  renderPhotoSticker,
} from '../utils/photoStickerProcessor';
import {
  buildCricutSheetPlan,
  computeEffectiveDpi,
  CRICUT_MACHINES,
  CRICUT_PAPER_BASES,
  CricutMachineId,
  CricutPaperSizeId,
  downloadCricutPng,
  downloadCricutSvg,
  exportCricutPhotoSheetPdf,
  formatDim,
  getPaperPresetForMachine,
  inToMm,
  MM_PER_INCH,
  mmToIn,
  SizeUnit,
} from '../utils/cricutExport';
import {
  disconnectGoogleDrive,
  isGoogleDriveConnected,
  pickImageFromGoogleDrive,
} from '../utils/googleDrivePicker';
import { asmrAudio } from '../utils/asmrAudio';

interface PhotoCricutModalProps {
  isOpen: boolean;
  initialFile: File | null;
  onClearInitialFile: () => void;
  onClose: () => void;
  onSendToPrinter: (payload: {
    title: string;
    dataUrl: string;
    aspectRatio: number;
    sizeMm: number;
  }) => void;
}

const SIZE_PRESETS_IN = [1.5, 2, 2.5, 3, 4, 5, 6, 7] as const;

export const PhotoCricutModal: React.FC<PhotoCricutModalProps> = ({
  isOpen,
  initialFile,
  onClearInitialFile,
  onClose,
  onSendToPrinter,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sourceRef = useRef<LoadedPhotoSource | null>(null);
  const panDragRef = useRef<{
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
    boxW: number;
    boxH: number;
  } | null>(null);

  const [source, setSource] = useState<LoadedPhotoSource | null>(null);
  const [title, setTitle] = useState('');
  const [settings, setSettings] = useState<PhotoStickerSettings>(
    DEFAULT_PHOTO_STICKER_SETTINGS,
  );
  const [unit, setUnit] = useState<SizeUnit>('in');
  const [widthMm, setWidthMm] = useState(inToMm(3));
  const [heightMm, setHeightMm] = useState(inToMm(3));
  const [lockAspect, setLockAspect] = useState(true);

  const [machineId, setMachineId] = useState<CricutMachineId>('maker5');
  const [paperId, setPaperId] = useState<CricutPaperSizeId>('letter');
  const [copiesMode, setCopiesMode] = useState<'auto' | 'custom'>('auto');
  const [customCopies, setCustomCopies] = useState(4);
  const [gapMm, setGapMm] = useState(4);
  const [includeCutGuides, setIncludeCutGuides] = useState(true);
  const [includeCutContourSvg, setIncludeCutContourSvg] = useState(true);

  const [previewTab, setPreviewTab] = useState<'sticker' | 'sheet'>('sticker');
  const [previewResult, setPreviewResult] = useState<RenderedStickerResult | null>(null);
  const [isExporting, setIsExporting] = useState<string | null>(null);
  const [isPickingFromDrive, setIsPickingFromDrive] = useState(false);
  const [driveConnected, setDriveConnected] = useState(() => isGoogleDriveConnected());
  const [isDragOver, setIsDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  sourceRef.current = source;

  const replaceSource = useCallback((next: LoadedPhotoSource | null) => {
    setSource((prev) => {
      if (prev && prev !== next) {
        disposePhotoSource(prev);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    return () => {
      disposePhotoSource(sourceRef.current);
    };
  }, []);

  const machine = CRICUT_MACHINES[machineId];
  const paper = useMemo(
    () => getPaperPresetForMachine(machineId, paperId),
    [machineId, paperId],
  );

  // If switching back to Maker 4 from a large Maker 5 format (Legal/Tabloid/A3), fall back to Letter
  const handleSelectMachine = useCallback((nextMachineId: CricutMachineId) => {
    asmrAudio.playUiClick('soft');
    setMachineId(nextMachineId);
    setPaperId((prev) =>
      CRICUT_MACHINES[nextMachineId].supportedPapers.includes(prev) ? prev : 'letter',
    );
  }, []);

  const loadSelectedFile = useCallback(
    async (file: File) => {
      setError(null);
      setStatusMessage(null);
      try {
        const loaded = await loadPhotoFile(file);
        replaceSource(loaded);
        setTitle(loaded.title);
        setPreviewTab('sticker');

        const targetLongMm = inToMm(3);
        const ratio = Math.max(0.25, Math.min(4, loaded.aspectRatio));
        if (ratio >= 1) {
          setWidthMm(targetLongMm);
          setHeightMm(targetLongMm / ratio);
        } else {
          setHeightMm(targetLongMm);
          setWidthMm(targetLongMm * ratio);
        }

        setSettings({
          ...DEFAULT_PHOTO_STICKER_SETTINGS,
          shape: 'rounded_rect',
          bgColorHex: loaded.sampledCornerHex,
        });
        setLockAspect(true);
        asmrAudio.playUiClick('soft');
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Could not load photo.');
      }
    },
    [replaceSource],
  );

  const handlePickFromGoogleDrive = useCallback(async () => {
    if (isPickingFromDrive) return;
    setError(null);
    setStatusMessage(null);
    setIsPickingFromDrive(true);
    try {
      asmrAudio.playUiClick('pill');
      const picked = await pickImageFromGoogleDrive({
        title: 'Choose a Photo for Cricut Maker 4 / 5',
        preferJpeg: true,
      });
      setDriveConnected(isGoogleDriveConnected());
      if (picked) {
        await loadSelectedFile(picked.file);
      }
    } catch (err: unknown) {
      setDriveConnected(isGoogleDriveConnected());
      setError(
        err instanceof Error ? err.message : 'Could not load photo from Google Drive.',
      );
    } finally {
      setIsPickingFromDrive(false);
    }
  }, [isPickingFromDrive, loadSelectedFile]);

  const handleDisconnectDrive = useCallback(() => {
    asmrAudio.playUiClick('soft');
    disconnectGoogleDrive();
    setDriveConnected(false);
    setStatusMessage('Disconnected Google Drive session.');
  }, []);

  useEffect(() => {
    if (isOpen && initialFile) {
      void loadSelectedFile(initialFile);
      onClearInitialFile();
    }
  }, [isOpen, initialFile, loadSelectedFile, onClearInitialFile]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const handleSelectShape = useCallback(
    (shape: PhotoCutShape) => {
      asmrAudio.playUiClick('soft');
      setSettings((prev) => ({
        ...prev,
        shape,
        removeBackground: shape === 'diecut' ? true : prev.removeBackground,
      }));
      if (shape === 'circle' || shape === 'heart' || shape === 'star') {
        const avg = Math.min(Math.max(widthMm, heightMm), paper.ptcMaxWidthMm - 8);
        setWidthMm(avg);
        setHeightMm(avg);
      } else if (source && lockAspect) {
        const longEdge = Math.max(widthMm, heightMm);
        if (source.aspectRatio >= 1) {
          setWidthMm(longEdge);
          setHeightMm(longEdge / source.aspectRatio);
        } else {
          setHeightMm(longEdge);
          setWidthMm(longEdge * source.aspectRatio);
        }
      }
    },
    [heightMm, lockAspect, paper.ptcMaxWidthMm, source, widthMm],
  );

  const handleWidthChange = useCallback(
    (nextDisplayVal: number) => {
      if (!Number.isFinite(nextDisplayVal) || nextDisplayVal <= 0) return;
      const clampedMm = Math.max(
        12.7,
        Math.min(paper.widthMm, unit === 'in' ? inToMm(nextDisplayVal) : nextDisplayVal),
      );
      const ratio = widthMm / Math.max(1, heightMm);
      setWidthMm(clampedMm);
      if (lockAspect && ratio > 0) {
        setHeightMm(Math.max(12.7, clampedMm / ratio));
      }
    },
    [heightMm, lockAspect, paper.widthMm, unit, widthMm],
  );

  const handleHeightChange = useCallback(
    (nextDisplayVal: number) => {
      if (!Number.isFinite(nextDisplayVal) || nextDisplayVal <= 0) return;
      const clampedMm = Math.max(
        12.7,
        Math.min(paper.heightMm, unit === 'in' ? inToMm(nextDisplayVal) : nextDisplayVal),
      );
      const ratio = widthMm / Math.max(1, heightMm);
      setHeightMm(clampedMm);
      if (lockAspect && ratio > 0) {
        setWidthMm(Math.max(12.7, clampedMm * ratio));
      }
    },
    [heightMm, lockAspect, paper.heightMm, unit, widthMm],
  );

  const handleApplyPresetInches = useCallback(
    (inches: number) => {
      asmrAudio.playUiClick('soft');
      const targetMm = inToMm(inches);
      const ratio = widthMm / Math.max(1, heightMm);
      if (ratio >= 1) {
        setWidthMm(targetMm);
        setHeightMm(Math.max(12.7, targetMm / ratio));
      } else {
        setHeightMm(targetMm);
        setWidthMm(Math.max(12.7, targetMm * ratio));
      }
    },
    [heightMm, widthMm],
  );

  useEffect(() => {
    if (!isOpen || !source) {
      setPreviewResult(null);
      return;
    }

    const previewTimer = window.setTimeout(() => {
      try {
        const aspect = widthMm / Math.max(1, heightMm);
        const maxPreviewSide = 560;
        const pW = aspect >= 1 ? maxPreviewSide : Math.round(maxPreviewSide * aspect);
        const pH = aspect >= 1 ? Math.round(maxPreviewSide / aspect) : maxPreviewSide;

        const rendered = renderPhotoSticker(source, settings, {
          targetWidthPx: pW,
          targetHeightPx: pH,
          widthMm,
          drawHairlineGuide: true,
          includeContour: false,
        });
        setPreviewResult(rendered);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Preview render failed.');
      }
    }, 35);

    return () => window.clearTimeout(previewTimer);
  }, [heightMm, isOpen, settings, source, widthMm]);

  const effectiveDpi = useMemo(() => {
    if (!source) return 300;
    return computeEffectiveDpi(source.naturalWidth, source.naturalHeight, widthMm, heightMm);
  }, [heightMm, source, widthMm]);

  const sheetPlan = useMemo(
    () =>
      buildCricutSheetPlan(
        machineId,
        paper.id,
        widthMm,
        heightMm,
        copiesMode === 'auto' ? 0 : customCopies,
        gapMm,
      ),
    [copiesMode, customCopies, gapMm, heightMm, machineId, paper.id, widthMm],
  );

  const renderForExport = useCallback(
    (includeContour: boolean, drawHairlineGuide: boolean): RenderedStickerResult => {
      if (!source) {
        throw new Error('Upload a photo first.');
      }
      const targetW = Math.round(mmToIn(widthMm) * 300);
      const targetH = Math.round(mmToIn(heightMm) * 300);
      return renderPhotoSticker(source, settings, {
        targetWidthPx: Math.max(300, targetW),
        targetHeightPx: Math.max(300, targetH),
        widthMm,
        drawHairlineGuide,
        includeContour,
      });
    },
    [heightMm, settings, source, widthMm],
  );

  const flashStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => {
      setStatusMessage((curr) => (curr === msg ? null : curr));
    }, 3600);
  }, []);

  const handleDownloadPng = useCallback(async () => {
    if (!source || isExporting) return;
    setIsExporting('png');
    setError(null);
    try {
      asmrAudio.playUiClick('print');
      const hiRes = renderForExport(false, false);
      await downloadCricutPng(hiRes, {
        title: title || source.title,
        machineId,
        widthMm,
        heightMm,
        dpi: 300,
      });
      flashStatus(
        `Saved ${machine.shortLabel} 300 DPI PNG (${formatDim(widthMm, unit)} × ${formatDim(heightMm, unit)})`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'PNG export failed.');
    } finally {
      setIsExporting(null);
    }
  }, [flashStatus, heightMm, isExporting, machine.shortLabel, machineId, renderForExport, source, title, unit, widthMm]);

  const handleDownloadSvg = useCallback(() => {
    if (!source || isExporting) return;
    setIsExporting('svg');
    setError(null);
    try {
      asmrAudio.playUiClick('print');
      const hiRes = renderForExport(settings.shape === 'diecut', false);
      downloadCricutSvg(hiRes, {
        title: title || source.title,
        machineId,
        shape: settings.shape,
        widthMm,
        heightMm,
        includeCutPath: includeCutContourSvg,
      });
      flashStatus(
        `Saved ${machine.shortLabel} SVG (${mmToIn(widthMm).toFixed(2)}" × ${mmToIn(heightMm).toFixed(2)}")`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'SVG export failed.');
    } finally {
      setIsExporting(null);
    }
  }, [
    flashStatus,
    heightMm,
    includeCutContourSvg,
    isExporting,
    machine.shortLabel,
    machineId,
    renderForExport,
    settings.shape,
    source,
    title,
    widthMm,
  ]);

  const handleDownloadSheetPdf = useCallback(() => {
    if (!source || isExporting) return;
    if (!sheetPlan.fitsSingleSticker) {
      setError(
        `Sticker exceeds ${machine.label} ${paper.shortLabel} Print Then Cut zone (${paper.ptcMaxWidthIn}" × ${paper.ptcMaxHeightIn}"). Shrink size or switch to a larger Maker 5 sheet.`,
      );
      return;
    }
    setIsExporting('pdf');
    setError(null);
    try {
      asmrAudio.playUiClick('print');
      const hiRes = renderForExport(false, includeCutGuides);
      const plan = exportCricutPhotoSheetPdf(hiRes, {
        title: title || source.title,
        machineId,
        paperId: paper.id,
        widthMm,
        heightMm,
        copies: copiesMode === 'auto' ? 0 : customCopies,
        gapMm,
        includeCutGuides,
        includeSafeAreaBox: true,
      });
      flashStatus(
        `Saved ${machine.shortLabel} ${paper.shortLabel} PDF (${plan.items.length} sticker${plan.items.length === 1 ? '' : 's'})`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'PDF export failed.');
    } finally {
      setIsExporting(null);
    }
  }, [
    copiesMode,
    customCopies,
    flashStatus,
    gapMm,
    heightMm,
    includeCutGuides,
    isExporting,
    machine.label,
    machine.shortLabel,
    machineId,
    paper.id,
    paper.ptcMaxHeightIn,
    paper.ptcMaxWidthIn,
    paper.shortLabel,
    renderForExport,
    sheetPlan.fitsSingleSticker,
    source,
    title,
    widthMm,
  ]);

  const handleSendTo3DPrinter = useCallback(() => {
    if (!source || isExporting) return;
    setIsExporting('send');
    setError(null);
    try {
      const aspect = widthMm / Math.max(1, heightMm);
      const side = 768;
      const wPx = aspect >= 1 ? side : Math.round(side * aspect);
      const hPx = aspect >= 1 ? Math.round(side / aspect) : side;
      const rendered = renderPhotoSticker(source, settings, {
        targetWidthPx: wPx,
        targetHeightPx: hPx,
        widthMm,
        drawHairlineGuide: true,
        includeContour: false,
      });
      onSendToPrinter({
        title: title || source.title,
        dataUrl: rendered.dataUrl,
        aspectRatio: aspect,
        sizeMm: Math.round(Math.max(widthMm, heightMm)),
      });
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not send photo to printer.');
    } finally {
      setIsExporting(null);
    }
  }, [heightMm, isExporting, onClose, onSendToPrinter, settings, source, title, widthMm]);

  const handleDropFile = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void loadSelectedFile(file);
    }
  };

  const handlePreviewPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!source || previewTab !== 'sticker') return;
    const rect = e.currentTarget.getBoundingClientRect();
    panDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origPanX: settings.panX,
      origPanY: settings.panY,
      boxW: Math.max(1, rect.width),
      boxH: Math.max(1, rect.height),
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePreviewPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = panDragRef.current;
    if (!drag) return;
    const dx = (e.clientX - drag.startX) / (drag.boxW * 0.45);
    const dy = (e.clientY - drag.startY) / (drag.boxH * 0.45);
    setSettings((prev) => ({
      ...prev,
      panX: Math.max(-1, Math.min(1, drag.origPanX + dx)),
      panY: Math.max(-1, Math.min(1, drag.origPanY + dy)),
    }));
  };

  const handlePreviewPointerUp = () => {
    panDragRef.current = null;
  };

  if (!isOpen) return null;

  const displayWidth =
    unit === 'in' ? Number(mmToIn(widthMm).toFixed(2)) : Math.round(widthMm * 10) / 10;
  const displayHeight =
    unit === 'in' ? Number(mmToIn(heightMm).toFixed(2)) : Math.round(heightMm * 10) / 10;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="photo-cricut-title"
    >
      <div className="w-full max-w-5xl max-h-[94dvh] border border-[#1A1A1A] bg-white flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-[#1A1A1A] flex flex-wrap items-center justify-between gap-2 bg-white">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 id="photo-cricut-title" className="text-sm sm:text-base font-bold text-[#141414]">
                PHOTO TO CRICUT STICKER
              </h2>
              <span className="px-2 py-0.5 text-[10px] font-bold border border-[#1A1A1A] bg-[#E7F8C8] text-[#141414] whitespace-nowrap">
                {machine.shortLabel} · {machine.badgeText}
              </span>
            </div>
            <p className="text-[11px] text-zinc-600 mt-0.5">
              Convert JPEG photos into sized, printable 300 DPI PNG, SVG & Print Then Cut sheets for Cricut Maker 4 & 5.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {/* Machine Switcher right in Header */}
            <div className="flex border border-[#1A1A1A]" role="group" aria-label="Cricut machine model">
              {(['maker4', 'maker5'] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={machineId === id}
                  onClick={() => handleSelectMachine(id)}
                  className={`px-2.5 py-1 text-[10.5px] font-bold cursor-pointer whitespace-nowrap transition-colors ${
                    machineId === id
                      ? 'bg-[#141414] text-[#9CE023]'
                      : 'bg-white text-zinc-700 hover:bg-[#E7F8C8]'
                  }`}
                >
                  {CRICUT_MACHINES[id].shortLabel}
                </button>
              ))}
            </div>
            {source && (
              <>
                <button
                  type="button"
                  disabled={isPickingFromDrive}
                  onClick={() => void handlePickFromGoogleDrive()}
                  title="Pick a different photo from Google Drive"
                  className="px-2.5 py-1 text-[11px] border border-[#1A1A1A] bg-white hover:bg-[#E7F8C8] disabled:opacity-50 cursor-pointer whitespace-nowrap inline-flex items-center gap-1"
                >
                  <svg width="11" height="10" viewBox="0 0 24 21" fill="none" aria-hidden="true">
                    <path d="M8.5 1H15.5L23 14H16L8.5 1Z" fill="#FBBC04" />
                    <path d="M1 14L8.5 1L12 7L4.5 20L1 14Z" fill="#0F9D58" />
                    <path d="M4.5 20L8 14H23L19.5 20H4.5Z" fill="#4285F4" />
                  </svg>
                  <span>{isPickingFromDrive ? 'DRIVE...' : 'DRIVE'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    asmrAudio.playUiClick('soft');
                    fileInputRef.current?.click();
                  }}
                  className="px-2.5 py-1 text-[11px] border border-[#1A1A1A] bg-white hover:bg-[#E7F8C8] cursor-pointer whitespace-nowrap"
                >
                  CHANGE PHOTO
                </button>
              </>
            )}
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
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/jpg,image/png,image/webp"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void loadSelectedFile(file);
            e.target.value = '';
          }}
          className="hidden"
          aria-label="Upload JPEG photo for Cricut sticker"
        />

        {/* Main Content */}
        {!source ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleDropFile}
            className="flex-1 p-6 sm:p-10 bg-[#fafafa] flex items-center justify-center overflow-y-auto"
          >
            <div
              className={`w-full max-w-lg border-2 border-dashed p-8 sm:p-10 text-center transition-colors ${
                isDragOver ? 'border-[#1A1A1A] bg-[#E7F8C8]' : 'border-zinc-400 bg-white'
              }`}
            >
              <div className="mx-auto w-14 h-14 border border-[#1A1A1A] bg-[#fafafa] flex items-center justify-center mb-4">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="16" stroke="#141414" strokeWidth="1.5" />
                  <circle cx="8.5" cy="9.5" r="2" fill="#9CE023" stroke="#141414" strokeWidth="1.2" />
                  <path
                    d="M4 17L9 12L13 16L16.5 12.5L20 16.5"
                    stroke="#141414"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <p className="text-sm font-bold text-[#141414]">DROP A JPEG PHOTO HERE</p>
              <p className="text-xs text-zinc-600 mt-1.5 leading-relaxed">
                Supports JPG, JPEG, PNG & WebP (up to 25 MB). Everything is processed privately
                in your browser at full print quality.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    asmrAudio.playUiClick('pill');
                    fileInputRef.current?.click();
                  }}
                  className="px-5 py-2.5 rounded-xl border border-[#1A1A1A] bg-[#9CE023] text-[#141414] text-xs font-bold tracking-wider hover:bg-[#8ed01b] cursor-pointer whitespace-nowrap"
                >
                  CHOOSE JPEG PHOTO
                </button>
                <button
                  type="button"
                  disabled={isPickingFromDrive}
                  onClick={() => void handlePickFromGoogleDrive()}
                  className="px-4 py-2.5 rounded-xl border border-[#1A1A1A] bg-white text-[#141414] text-xs font-bold tracking-wider hover:bg-[#E7F8C8] disabled:opacity-50 cursor-pointer whitespace-nowrap inline-flex items-center gap-2"
                >
                  <svg width="14" height="12" viewBox="0 0 24 21" fill="none" aria-hidden="true">
                    <path d="M8.5 1H15.5L23 14H16L8.5 1Z" fill="#FBBC04" />
                    <path d="M1 14L8.5 1L12 7L4.5 20L1 14Z" fill="#0F9D58" />
                    <path d="M4.5 20L8 14H23L19.5 20H4.5Z" fill="#4285F4" />
                  </svg>
                  <span>{isPickingFromDrive ? 'OPENING DRIVE...' : 'FROM GOOGLE DRIVE'}</span>
                </button>
              </div>
              {driveConnected && (
                <button
                  type="button"
                  onClick={handleDisconnectDrive}
                  className="mt-2.5 text-[10px] underline text-zinc-500 hover:text-[#141414] cursor-pointer"
                >
                  Disconnect Google Drive
                </button>
              )}
              {error && <p className="text-xs text-red-600 mt-3">{error}</p>}
              <div className="mt-6 pt-4 border-t border-zinc-200 grid grid-cols-3 gap-2 text-[10px] text-zinc-600">
                <div>
                  <div className="font-bold text-[#141414]">MAKER 4</div>
                  <div>6.75″ × 9.25″ Letter</div>
                </div>
                <div>
                  <div className="font-bold text-[#141414]">MAKER 5</div>
                  <div>7.44″ × 9.94″ + A3/Tab</div>
                </div>
                <div>
                  <div className="font-bold text-[#141414]">300 DPI</div>
                  <div>PNG · SVG · PDF</div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 grid grid-cols-1 lg:grid-cols-[1.08fr_0.92fr] min-h-0 overflow-y-auto lg:overflow-hidden">
            {/* LEFT: Live Interactive Preview */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={handleDropFile}
              className={`bg-zinc-100 border-b lg:border-b-0 lg:border-r border-[#1A1A1A] flex flex-col min-h-[300px] lg:min-h-0 ${
                isDragOver ? 'ring-2 ring-inset ring-[#9CE023]' : ''
              }`}
            >
              {/* Preview Tabs + Status Badges */}
              <div className="px-4 py-2 border-b border-zinc-300 bg-[#fafafa] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      asmrAudio.playUiClick('soft');
                      setPreviewTab('sticker');
                    }}
                    className={`px-2.5 py-1 border cursor-pointer whitespace-nowrap ${
                      previewTab === 'sticker'
                        ? 'border-[#1A1A1A] bg-[#141414] text-white font-semibold'
                        : 'border-zinc-300 bg-white text-zinc-700 hover:border-[#1A1A1A]'
                    }`}
                  >
                    STICKER
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      asmrAudio.playUiClick('soft');
                      setPreviewTab('sheet');
                    }}
                    className={`px-2.5 py-1 border cursor-pointer whitespace-nowrap ${
                      previewTab === 'sheet'
                        ? 'border-[#1A1A1A] bg-[#141414] text-white font-semibold'
                        : 'border-zinc-300 bg-white text-zinc-700 hover:border-[#1A1A1A]'
                    }`}
                  >
                    CUT SHEET ({sheetPlan.items.length})
                  </button>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className={`px-1.5 py-0.5 border text-[10px] font-semibold tabular-nums whitespace-nowrap ${
                      effectiveDpi >= 260
                        ? 'border-emerald-700 bg-emerald-50 text-emerald-800'
                        : effectiveDpi >= 170
                          ? 'border-amber-600 bg-amber-50 text-amber-800'
                          : 'border-red-600 bg-red-50 text-red-700'
                    }`}
                    title={`Source photo: ${source.naturalWidth} × ${source.naturalHeight} px`}
                  >
                    {effectiveDpi} DPI
                  </span>
                  <span
                    className={`px-1.5 py-0.5 border text-[10px] font-semibold whitespace-nowrap ${
                      sheetPlan.fitsSingleSticker
                        ? 'border-[#1A1A1A] bg-[#E7F8C8] text-[#141414]'
                        : 'border-red-600 bg-red-50 text-red-700'
                    }`}
                  >
                    {sheetPlan.fitsSingleSticker
                      ? `✓ ${machine.shortLabel} FIT`
                      : `EXCEEDS ${machine.shortLabel}`}
                  </span>
                </div>
              </div>

              {/* Preview Stage */}
              <div className="flex-1 p-4 sm:p-5 flex flex-col items-center justify-center relative overflow-hidden">
                {previewTab === 'sticker' ? (
                  <>
                    <div
                      onPointerDown={handlePreviewPointerDown}
                      onPointerMove={handlePreviewPointerMove}
                      onPointerUp={handlePreviewPointerUp}
                      onPointerCancel={handlePreviewPointerUp}
                      title="Drag inside the preview to reposition the photo"
                      className="relative flex items-center justify-center border border-[#1A1A1A] shadow-sm cursor-grab active:cursor-grabbing select-none touch-none max-w-full max-h-[340px] lg:max-h-[410px]"
                      style={{
                        backgroundImage:
                          'linear-gradient(45deg, #e7e7ec 25%, transparent 25%), linear-gradient(-45deg, #e7e7ec 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e7e7ec 75%), linear-gradient(-45deg, transparent 75%, #e7e7ec 75%)',
                        backgroundSize: '18px 18px',
                        backgroundPosition: '0 0, 0 9px, 9px -9px, -9px 0',
                        backgroundColor: '#f8f8fb',
                        padding: '16px',
                      }}
                    >
                      {previewResult && (
                        <img
                          src={previewResult.dataUrl}
                          alt={title || 'Photo sticker preview'}
                          draggable={false}
                          className="max-w-[260px] sm:max-w-[320px] max-h-[260px] sm:max-h-[340px] w-auto h-auto object-contain drop-shadow-[0_6px_14px_rgba(0,0,0,0.16)]"
                        />
                      )}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-zinc-600 tabular-nums">
                      <span className="font-bold text-[#141414]">
                        {mmToIn(widthMm).toFixed(2)}″ × {mmToIn(heightMm).toFixed(2)}″
                      </span>
                      <span>
                        ({Math.round(widthMm)} × {Math.round(heightMm)} mm)
                      </span>
                      <span>
                        SRC: {source.naturalWidth}×{source.naturalHeight}px
                      </span>
                    </div>
                    <p className="text-[10px] text-zinc-500 mt-1">
                      Drag photo to reposition crop · White vinyl border prints ready for blade cutting
                    </p>
                  </>
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center">
                    <div
                      className="relative bg-white border border-[#1A1A1A] shadow-sm w-full max-w-[300px]"
                      style={{ aspectRatio: `${paper.widthMm} / ${paper.heightMm}` }}
                    >
                      {/* Cricut Print Then Cut Safe Area Box */}
                      <div
                        className="absolute border border-dashed border-[#6E9E1F] bg-[#E7F8C8]/20"
                        style={{
                          left: `${(paper.ptcMarginXMm / paper.widthMm) * 100}%`,
                          top: `${(paper.ptcMarginYMm / paper.heightMm) * 100}%`,
                          width: `${(paper.ptcMaxWidthMm / paper.widthMm) * 100}%`,
                          height: `${(paper.ptcMaxHeightMm / paper.heightMm) * 100}%`,
                        }}
                      >
                        <span className="absolute -top-3.5 left-0 text-[7px] font-bold text-[#4f7314] whitespace-nowrap">
                          {machine.shortLabel} PTC {paper.ptcMaxWidthIn}″×{paper.ptcMaxHeightIn}″
                        </span>
                      </div>

                      {sheetPlan.fitsSingleSticker ? (
                        sheetPlan.items.map((item, idx) => (
                          <div
                            key={`${idx}-${item.xMm}-${item.yMm}`}
                            className={`absolute flex items-center justify-center ${
                              includeCutGuides ? 'border border-dashed border-zinc-400' : ''
                            }`}
                            style={{
                              left: `${(item.xMm / paper.widthMm) * 100}%`,
                              top: `${(item.yMm / paper.heightMm) * 100}%`,
                              width: `${(item.widthMm / paper.widthMm) * 100}%`,
                              height: `${(item.heightMm / paper.heightMm) * 100}%`,
                            }}
                          >
                            {previewResult && (
                              <img
                                src={previewResult.dataUrl}
                                alt=""
                                className="w-full h-full object-contain"
                              />
                            )}
                          </div>
                        ))
                      ) : (
                        <div className="absolute inset-0 flex items-center justify-center p-4 text-center">
                          <div className="bg-red-50 border border-red-400 p-2.5 text-[10px] text-red-700 font-semibold">
                            Sticker exceeds {machine.label} {paper.shortLabel} PTC zone (
                            {paper.ptcMaxWidthIn}″ × {paper.ptcMaxHeightIn}″). Reduce size or try a
                            larger sheet.
                          </div>
                        </div>
                      )}
                    </div>
                    <p className="text-[10.5px] text-zinc-600 mt-2.5 tabular-nums text-center">
                      {paper.label} · {sheetPlan.items.length} / {sheetPlan.maxFitCount} max copies fit
                      {paper.requiresLargeMat ? ' · Requires 12×24″ mat' : ''}
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT: Sizing, Cut Shape, Background Removal & Sheet Controls */}
            <div className="p-4 overflow-y-auto flex flex-col gap-4 bg-white text-xs">
              <div>
                <label className="block text-[10px] font-bold text-zinc-500 tracking-wider mb-1">
                  STICKER NAME
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={48}
                  placeholder="My Photo Sticker"
                  className="w-full px-2.5 py-1.5 border border-[#1A1A1A] bg-white text-xs focus:outline-none focus:bg-[#fafafa]"
                />
              </div>

              {/* 1. PRINT SIZE */}
              <section className="border-t border-zinc-200 pt-3">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[10px] font-bold text-[#141414] tracking-wider">
                    1. PRINT SIZE (EXACT SCALE)
                  </span>
                  <div className="flex border border-[#1A1A1A]">
                    <button
                      type="button"
                      onClick={() => {
                        asmrAudio.playUiClick('soft');
                        setUnit('in');
                      }}
                      className={`px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                        unit === 'in' ? 'bg-[#141414] text-white' : 'bg-white text-zinc-700'
                      }`}
                    >
                      IN
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        asmrAudio.playUiClick('soft');
                        setUnit('mm');
                      }}
                      className={`px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                        unit === 'mm' ? 'bg-[#141414] text-white' : 'bg-white text-zinc-700'
                      }`}
                    >
                      MM
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1 mb-2.5">
                  {SIZE_PRESETS_IN.map((presetIn) => {
                    const currentLongIn = mmToIn(Math.max(widthMm, heightMm));
                    const isActive = Math.abs(currentLongIn - presetIn) < 0.08;
                    const label =
                      unit === 'in'
                        ? `${presetIn}"`
                        : `${Math.round(presetIn * MM_PER_INCH)}mm`;
                    return (
                      <button
                        key={presetIn}
                        type="button"
                        onClick={() => handleApplyPresetInches(presetIn)}
                        className={`px-2 py-0.5 text-[10.5px] border cursor-pointer tabular-nums ${
                          isActive
                            ? 'border-[#1A1A1A] bg-[#9CE023] font-bold text-[#141414]'
                            : 'border-zinc-300 bg-white text-zinc-700 hover:border-[#1A1A1A]'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
                  <label className="block">
                    <span className="text-[10px] text-zinc-500">WIDTH ({unit})</span>
                    <input
                      type="number"
                      min={unit === 'in' ? 0.5 : 13}
                      max={unit === 'in' ? Number(paper.widthIn.toFixed(1)) : Math.round(paper.widthMm)}
                      step={unit === 'in' ? 0.1 : 1}
                      value={displayWidth}
                      onChange={(e) => handleWidthChange(Number(e.target.value))}
                      className="mt-0.5 w-full px-2 py-1 border border-[#1A1A1A] text-xs tabular-nums focus:outline-none"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      asmrAudio.playUiClick('soft');
                      setLockAspect((v) => !v);
                    }}
                    title={lockAspect ? 'Aspect ratio locked' : 'Aspect ratio unlocked'}
                    aria-label={lockAspect ? 'Unlock aspect ratio' : 'Lock aspect ratio'}
                    className={`h-[29px] px-2 border text-[10px] font-bold cursor-pointer ${
                      lockAspect
                        ? 'border-[#1A1A1A] bg-[#E7F8C8] text-[#141414]'
                        : 'border-zinc-300 bg-white text-zinc-500'
                    }`}
                  >
                    {lockAspect ? 'LOCK' : 'FREE'}
                  </button>
                  <label className="block">
                    <span className="text-[10px] text-zinc-500">HEIGHT ({unit})</span>
                    <input
                      type="number"
                      min={unit === 'in' ? 0.5 : 13}
                      max={unit === 'in' ? Number(paper.heightIn.toFixed(1)) : Math.round(paper.heightMm)}
                      step={unit === 'in' ? 0.1 : 1}
                      value={displayHeight}
                      onChange={(e) => handleHeightChange(Number(e.target.value))}
                      className="mt-0.5 w-full px-2 py-1 border border-[#1A1A1A] text-xs tabular-nums focus:outline-none"
                    />
                  </label>
                </div>

                <label className="flex items-center gap-2 mt-2 text-[10.5px]">
                  <span className="text-zinc-500 w-12">SCALE</span>
                  <input
                    type="range"
                    min={inToMm(0.75)}
                    max={Math.min(paper.ptcMaxWidthMm, paper.ptcMaxHeightMm)}
                    step={1}
                    value={Math.min(
                      Math.max(widthMm, heightMm),
                      Math.min(paper.ptcMaxWidthMm, paper.ptcMaxHeightMm),
                    )}
                    onChange={(e) => {
                      const nextLong = Number(e.target.value);
                      const ratio = widthMm / Math.max(1, heightMm);
                      if (ratio >= 1) {
                        setWidthMm(nextLong);
                        setHeightMm(Math.max(12.7, nextLong / ratio));
                      } else {
                        setHeightMm(nextLong);
                        setWidthMm(Math.max(12.7, nextLong * ratio));
                      }
                    }}
                    className="flex-1 accent-[#141414] cursor-pointer"
                  />
                  <span className="tabular-nums font-semibold w-14 text-right">
                    {formatDim(Math.max(widthMm, heightMm), unit)}
                  </span>
                </label>
              </section>

              {/* 2. CUT SHAPE & VINYL BORDER */}
              <section className="border-t border-zinc-200 pt-3">
                <span className="block text-[10px] font-bold text-[#141414] tracking-wider mb-2">
                  2. CUT SHAPE & WHITE VINYL BORDER
                </span>
                <div className="flex flex-wrap gap-1 mb-2.5">
                  {PHOTO_SHAPE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectShape(opt.id)}
                      title={opt.label}
                      className={`px-2 py-1 text-[10px] border cursor-pointer whitespace-nowrap ${
                        settings.shape === opt.id
                          ? 'border-[#1A1A1A] bg-[#141414] text-white font-bold'
                          : 'border-zinc-300 bg-white text-zinc-700 hover:border-[#1A1A1A]'
                      }`}
                    >
                      {opt.shortLabel}
                    </button>
                  ))}
                </div>

                <label className="flex items-center gap-2 text-[10.5px]">
                  <span className="text-zinc-500 w-16">BORDER</span>
                  <input
                    type="range"
                    min={0}
                    max={8}
                    step={0.5}
                    value={settings.borderSizeMm}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        borderSizeMm: Number(e.target.value),
                      }))
                    }
                    className="flex-1 accent-[#141414] cursor-pointer"
                  />
                  <span className="tabular-nums font-semibold w-14 text-right">
                    {unit === 'in'
                      ? `${mmToIn(settings.borderSizeMm).toFixed(2)}"`
                      : `${settings.borderSizeMm.toFixed(1)}mm`}
                  </span>
                </label>

                <label className="flex items-center gap-2 mt-2 text-[10.5px] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={settings.showCutLine}
                    onChange={(e) =>
                      setSettings((prev) => ({ ...prev, showCutLine: e.target.checked }))
                    }
                    className="accent-[#141414]"
                  />
                  <span>Subtle edge hairline (easier to inspect border)</span>
                </label>
              </section>

              {/* 3. BACKGROUND REMOVAL & PHOTO TUNE */}
              <section className="border-t border-zinc-200 pt-3">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[10px] font-bold text-[#141414] tracking-wider">
                    3. BACKGROUND & PHOTO TUNE
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      asmrAudio.playUiClick('soft');
                      setSettings((prev) => ({
                        ...prev,
                        zoom: 1,
                        panX: 0,
                        panY: 0,
                        rotationDeg: 0,
                        brightness: 100,
                        contrast: 105,
                        saturation: 108,
                      }));
                    }}
                    className="text-[10px] underline text-zinc-500 hover:text-[#141414] cursor-pointer"
                  >
                    RESET TUNE
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="flex items-center gap-2 text-[11px] cursor-pointer select-none font-medium">
                    <input
                      type="checkbox"
                      checked={settings.removeBackground}
                      onChange={(e) =>
                        setSettings((prev) => ({
                          ...prev,
                          removeBackground: e.target.checked,
                        }))
                      }
                      className="accent-[#141414]"
                    />
                    <span>Remove solid background</span>
                  </label>
                  {settings.removeBackground && (
                    <label className="flex items-center gap-1.5 text-[10px] text-zinc-600 cursor-pointer">
                      <span>BG</span>
                      <input
                        type="color"
                        value={settings.bgColorHex || source.sampledCornerHex}
                        onChange={(e) =>
                          setSettings((prev) => ({ ...prev, bgColorHex: e.target.value }))
                        }
                        className="w-5 h-5 border border-[#1A1A1A] p-0 cursor-pointer"
                        title="Target background color to remove"
                      />
                    </label>
                  )}
                </div>

                {settings.removeBackground && (
                  <label className="flex items-center gap-2 text-[10.5px] mb-2">
                    <span className="text-zinc-500 w-16">STRENGTH</span>
                    <input
                      type="range"
                      min={5}
                      max={85}
                      step={1}
                      value={settings.bgTolerance}
                      onChange={(e) =>
                        setSettings((prev) => ({
                          ...prev,
                          bgTolerance: Number(e.target.value),
                        }))
                      }
                      className="flex-1 accent-[#141414] cursor-pointer"
                    />
                    <span className="tabular-nums font-semibold w-10 text-right">
                      {settings.bgTolerance}%
                    </span>
                  </label>
                )}

                <div className="grid grid-cols-1 gap-1.5 text-[10.5px]">
                  <label className="flex items-center gap-2">
                    <span className="text-zinc-500 w-16">ZOOM</span>
                    <input
                      type="range"
                      min={1}
                      max={3}
                      step={0.05}
                      value={settings.zoom}
                      onChange={(e) =>
                        setSettings((prev) => ({ ...prev, zoom: Number(e.target.value) }))
                      }
                      className="flex-1 accent-[#141414] cursor-pointer"
                    />
                    <span className="tabular-nums w-10 text-right">{settings.zoom.toFixed(1)}×</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <span className="text-zinc-500 w-16">ROTATE</span>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={1}
                      value={settings.rotationDeg}
                      onChange={(e) =>
                        setSettings((prev) => ({
                          ...prev,
                          rotationDeg: Number(e.target.value),
                        }))
                      }
                      className="flex-1 accent-[#141414] cursor-pointer"
                    />
                    <span className="tabular-nums w-10 text-right">{settings.rotationDeg}°</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <span className="text-zinc-500 w-16">BRIGHT</span>
                    <input
                      type="range"
                      min={60}
                      max={140}
                      step={1}
                      value={settings.brightness}
                      onChange={(e) =>
                        setSettings((prev) => ({
                          ...prev,
                          brightness: Number(e.target.value),
                        }))
                      }
                      className="flex-1 accent-[#141414] cursor-pointer"
                    />
                    <span className="tabular-nums w-10 text-right">{settings.brightness}%</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <span className="text-zinc-500 w-16">CONTRAST</span>
                    <input
                      type="range"
                      min={60}
                      max={150}
                      step={1}
                      value={settings.contrast}
                      onChange={(e) =>
                        setSettings((prev) => ({
                          ...prev,
                          contrast: Number(e.target.value),
                        }))
                      }
                      className="flex-1 accent-[#141414] cursor-pointer"
                    />
                    <span className="tabular-nums w-10 text-right">{settings.contrast}%</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <span className="text-zinc-500 w-16">COLOR</span>
                    <input
                      type="range"
                      min={0}
                      max={180}
                      step={1}
                      value={settings.saturation}
                      onChange={(e) =>
                        setSettings((prev) => ({
                          ...prev,
                          saturation: Number(e.target.value),
                        }))
                      }
                      className="flex-1 accent-[#141414] cursor-pointer"
                    />
                    <span className="tabular-nums w-10 text-right">{settings.saturation}%</span>
                  </label>
                </div>
              </section>

              {/* 4. CRICUT PRINT SHEET */}
              <section className="border-t border-zinc-200 pt-3">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[10px] font-bold text-[#141414] tracking-wider">
                    4. {machine.shortLabel} PRINT SHEET & COPIES
                  </span>
                  <span className="text-[9.5px] text-zinc-500 tabular-nums">
                    MAX {paper.ptcMaxWidthIn}″×{paper.ptcMaxHeightIn}″
                  </span>
                </div>

                <div className="flex flex-wrap gap-1 mb-2">
                  {machine.supportedPapers.map((id) => {
                    const p = CRICUT_PAPER_BASES[id];
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          asmrAudio.playUiClick('soft');
                          setPaperId(id);
                        }}
                        title={p.label}
                        className={`px-2 py-1 text-[10px] border cursor-pointer whitespace-nowrap ${
                          paper.id === id
                            ? 'border-[#1A1A1A] bg-[#141414] text-white font-bold'
                            : 'border-zinc-300 bg-white text-zinc-700 hover:border-[#1A1A1A]'
                        }`}
                      >
                        {p.shortLabel}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <button
                    type="button"
                    onClick={() => {
                      asmrAudio.playUiClick('soft');
                      setCopiesMode('auto');
                      setPreviewTab('sheet');
                    }}
                    className={`px-2 py-1 text-[10px] border cursor-pointer ${
                      copiesMode === 'auto'
                        ? 'border-[#1A1A1A] bg-[#E7F8C8] font-bold'
                        : 'border-zinc-300 bg-white text-zinc-700'
                    }`}
                  >
                    AUTO-FILL ({sheetPlan.maxFitCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      asmrAudio.playUiClick('soft');
                      setCopiesMode('custom');
                      setPreviewTab('sheet');
                    }}
                    className={`px-2 py-1 text-[10px] border cursor-pointer ${
                      copiesMode === 'custom'
                        ? 'border-[#1A1A1A] bg-[#E7F8C8] font-bold'
                        : 'border-zinc-300 bg-white text-zinc-700'
                    }`}
                  >
                    CUSTOM
                  </button>
                  {copiesMode === 'custom' && (
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, sheetPlan.maxFitCount)}
                      value={customCopies}
                      onChange={(e) =>
                        setCustomCopies(
                          Math.max(1, Math.min(sheetPlan.maxFitCount || 1, Number(e.target.value) || 1)),
                        )
                      }
                      className="w-16 px-2 py-0.5 border border-[#1A1A1A] text-xs tabular-nums"
                      aria-label="Number of sticker copies on sheet"
                    />
                  )}
                  <label className="flex items-center gap-1 text-[10px] text-zinc-600 ml-auto">
                    <span>GAP</span>
                    <input
                      type="number"
                      min={1}
                      max={18}
                      value={gapMm}
                      onChange={(e) => setGapMm(Math.max(1, Math.min(18, Number(e.target.value) || 4)))}
                      className="w-12 px-1.5 py-0.5 border border-zinc-300 text-xs tabular-nums"
                    />
                    <span>mm</span>
                  </label>
                </div>

                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10.5px]">
                  <label className="flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeCutGuides}
                      onChange={(e) => setIncludeCutGuides(e.target.checked)}
                      className="accent-[#141414]"
                    />
                    <span>Dashed PDF trim guides</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeCutContourSvg}
                      onChange={(e) => setIncludeCutContourSvg(e.target.checked)}
                      className="accent-[#141414]"
                    />
                    <span>SVG cut-contour path</span>
                  </label>
                </div>

                <p className="mt-2.5 text-[10px] leading-relaxed text-zinc-500 bg-[#fafafa] border border-zinc-200 p-2">
                  <strong className="text-[#141414]">{machine.label} tip:</strong> {machine.description}{' '}
                  {paper.requiresLargeMat && (
                    <>
                      <strong>Use a 12×24″ mat</strong> for {paper.shortLabel} sheets.{' '}
                    </>
                  )}
                  Upload the <strong>300 DPI PNG</strong> or <strong>SVG</strong> into Cricut Design
                  Space (<em>Print Then Cut</em>; for SVG select both layers and click <em>Flatten</em>).
                </p>
              </section>
            </div>
          </div>
        )}

        {/* Feedback / Error Strip */}
        {(error || statusMessage) && source && (
          <div
            className={`px-4 py-1.5 text-xs border-t ${
              error
                ? 'border-red-300 bg-red-50 text-red-700'
                : 'border-[#9CE023] bg-[#E7F8C8] text-[#141414]'
            }`}
          >
            {error || statusMessage}
          </div>
        )}

        {/* Footer Actions */}
        {source && (
          <div className="px-4 py-3 border-t border-[#1A1A1A] bg-white flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={Boolean(isExporting)}
              onClick={handleSendTo3DPrinter}
              className="px-3.5 py-2 border border-[#1A1A1A] bg-white text-[11px] font-semibold text-[#141414] hover:bg-zinc-100 disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              SEND TO 3D PRINTER
            </button>

            <div className="flex flex-wrap items-center gap-2 ml-auto">
              <button
                type="button"
                disabled={Boolean(isExporting)}
                onClick={() => void handleDownloadPng()}
                className="px-3.5 py-2 border border-[#1A1A1A] bg-white text-[11px] font-semibold text-[#141414] hover:bg-[#E7F8C8] disabled:opacity-45 cursor-pointer whitespace-nowrap"
              >
                {isExporting === 'png' ? 'SAVING...' : '300 DPI PNG'}
              </button>
              <button
                type="button"
                disabled={Boolean(isExporting)}
                onClick={handleDownloadSvg}
                className="px-3.5 py-2 border border-[#1A1A1A] bg-white text-[11px] font-semibold text-[#141414] hover:bg-[#E7F8C8] disabled:opacity-45 cursor-pointer whitespace-nowrap"
              >
                {isExporting === 'svg' ? 'SAVING...' : 'CRICUT SVG'}
              </button>
              <button
                type="button"
                disabled={Boolean(isExporting) || !sheetPlan.fitsSingleSticker}
                onClick={handleDownloadSheetPdf}
                className="px-4 py-2 rounded-xl border border-[#1A1A1A] bg-[#9CE023] text-[#141414] text-[11px] font-bold tracking-wider hover:bg-[#8ed01b] disabled:opacity-40 cursor-pointer whitespace-nowrap"
              >
                {isExporting === 'pdf'
                  ? 'BUILDING PDF...'
                  : `${machine.shortLabel} ${paper.shortLabel} PDF (${sheetPlan.items.length})`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
