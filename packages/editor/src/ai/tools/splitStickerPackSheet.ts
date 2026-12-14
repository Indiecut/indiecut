import {
  colorKeyDistance,
  keyAlphaFromDistance,
} from "../../compositor/removeBgColor";
import {
  DEFAULT_REMOVE_BG_COLOR,
  DEFAULT_REMOVE_BG_KEY_COLOR,
} from "../../project/removeBgDefaults";
import { encodeRgbaPngAlpha, keyRgbaBuffer } from "./bakeStickerAlpha";
import type { StickerPackLayout } from "./stickerPackLayout";

export type StickerPackCrop = {
  label: string;
  /** Row-major cell index (0-based). */
  cellIndex: number;
  width: number;
  height: number;
  /** RGBA pixels with baked transparency (no green plate). */
  rgba: Uint8ClampedArray;
};

export type SplitStickerPackOk = {
  ok: true;
  stickers: StickerPackCrop[];
  failedLabels: string[];
};

export type SplitStickerPackErr = {
  ok: false;
  message: string;
  failedLabels: string[];
};

export type SplitStickerPackResult = SplitStickerPackOk | SplitStickerPackErr;

/** Minimum non-key pixels inside a cell to count as a successful subject. */
const MIN_SUBJECT_PIXELS = 24;
/** Fail the pack when more than this fraction of items have empty cells. */
export const STICKER_PACK_MAX_FAIL_RATIO = 0.25;
/** Inset each grid cell by this fraction of the short side (skip gutters). */
const CELL_INSET_FRAC = 0.04;
/** Pad bbox by this fraction of the cell short side (still green). */
const BBOX_PAD_FRAC = 0.06;

function isSubjectPixel(r: number, g: number, b: number): boolean {
  const [kr, kg, kb] = DEFAULT_REMOVE_BG_KEY_COLOR;
  const dist = colorKeyDistance(r, g, b, kr, kg, kb);
  const alpha = keyAlphaFromDistance(
    dist,
    DEFAULT_REMOVE_BG_COLOR.tolerance,
    DEFAULT_REMOVE_BG_COLOR.softness,
  );
  return alpha > 0.35;
}

export function cellRect(
  layout: StickerPackLayout,
  cellIndex: number,
  width: number,
  height: number,
): { x0: number; y0: number; x1: number; y1: number } {
  const col = cellIndex % layout.cols;
  const row = Math.floor(cellIndex / layout.cols);
  const cellW = width / layout.cols;
  const cellH = height / layout.rows;
  const inset = Math.max(
    1,
    Math.round(Math.min(cellW, cellH) * CELL_INSET_FRAC),
  );
  const x0 = Math.round(col * cellW) + inset;
  const y0 = Math.round(row * cellH) + inset;
  const x1 = Math.round((col + 1) * cellW) - inset;
  const y1 = Math.round((row + 1) * cellH) - inset;
  return {
    x0: Math.max(0, Math.min(width, x0)),
    y0: Math.max(0, Math.min(height, y0)),
    x1: Math.max(0, Math.min(width, Math.max(x0 + 1, x1))),
    y1: Math.max(0, Math.min(height, Math.max(y0 + 1, y1))),
  };
}

/** Bounding box of non-key pixels within a cell, or null if nearly empty. */
export function findNonKeyBBox(
  data: Uint8ClampedArray,
  width: number,
  _height: number,
  rect: { x0: number; y0: number; x1: number; y1: number },
): { x0: number; y0: number; x1: number; y1: number; count: number } | null {
  let minX = rect.x1;
  let minY = rect.y1;
  let maxX = rect.x0;
  let maxY = rect.y0;
  let count = 0;
  for (let y = rect.y0; y < rect.y1; y++) {
    for (let x = rect.x0; x < rect.x1; x++) {
      const i = (y * width + x) * 4;
      if (isSubjectPixel(data[i]!, data[i + 1]!, data[i + 2]!)) {
        count++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (count < MIN_SUBJECT_PIXELS) return null;
  return { x0: minX, y0: minY, x1: maxX + 1, y1: maxY + 1, count };
}

function fillGreen(rgba: Uint8ClampedArray): void {
  const [kr, kg, kb] = DEFAULT_REMOVE_BG_KEY_COLOR;
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = kr;
    rgba[i + 1] = kg;
    rgba[i + 2] = kb;
    rgba[i + 3] = 255;
  }
}

function cropRgba(
  data: Uint8ClampedArray,
  srcW: number,
  bbox: { x0: number; y0: number; x1: number; y1: number },
  pad: number,
  sheetW: number,
  sheetH: number,
): { width: number; height: number; rgba: Uint8ClampedArray } {
  const x0 = Math.max(0, bbox.x0 - pad);
  const y0 = Math.max(0, bbox.y0 - pad);
  const x1 = Math.min(sheetW, bbox.x1 + pad);
  const y1 = Math.min(sheetH, bbox.y1 + pad);
  const width = Math.max(1, x1 - x0);
  const height = Math.max(1, y1 - y0);
  const rgba = new Uint8ClampedArray(width * height * 4);
  // Start transparent; copy source plate then bake alpha below.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sx = x0 + x;
      const sy = y0 + y;
      const di = (y * width + x) * 4;
      if (sx < 0 || sy < 0 || sx >= srcW || sy >= sheetH) {
        rgba[di + 3] = 0;
        continue;
      }
      const si = (sy * srcW + sx) * 4;
      rgba[di] = data[si]!;
      rgba[di + 1] = data[si + 1]!;
      rgba[di + 2] = data[si + 2]!;
      rgba[di + 3] = 255;
    }
  }
  const keyed = keyRgbaBuffer(rgba, width, height, { tightCrop: true });
  return { width: keyed.width, height: keyed.height, rgba: keyed.rgba };
}

/**
 * Split a decoded RGBA sheet into per-label sticker crops with baked alpha.
 * Only the first `labels.length` row-major cells are extracted.
 */
export function splitStickerPackRgba(opts: {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  layout: StickerPackLayout;
  labels: string[];
}): SplitStickerPackResult {
  const { data, width, height, layout, labels } = opts;
  if (labels.length === 0) {
    return { ok: false, message: "no labels to extract", failedLabels: [] };
  }
  if (labels.length > layout.cellCount) {
    return {
      ok: false,
      message: `layout has ${layout.cellCount} cells but ${labels.length} labels`,
      failedLabels: labels.slice(),
    };
  }

  const stickers: StickerPackCrop[] = [];
  const failedLabels: string[] = [];
  const cellShort = Math.min(width / layout.cols, height / layout.rows);
  const pad = Math.max(2, Math.round(cellShort * BBOX_PAD_FRAC));

  for (let i = 0; i < labels.length; i++) {
    const label = labels[i]!;
    const rect = cellRect(layout, i, width, height);
    const bbox = findNonKeyBBox(data, width, height, rect);
    if (!bbox) {
      failedLabels.push(label);
      continue;
    }
    const crop = cropRgba(data, width, bbox, pad, width, height);
    stickers.push({
      label,
      cellIndex: i,
      width: crop.width,
      height: crop.height,
      rgba: crop.rgba,
    });
  }

  const failRatio = failedLabels.length / labels.length;
  if (failRatio > STICKER_PACK_MAX_FAIL_RATIO || stickers.length === 0) {
    return {
      ok: false,
      message: `sticker pack split failed: ${failedLabels.length}/${labels.length} cells empty or unreadable`,
      failedLabels,
    };
  }

  return { ok: true, stickers, failedLabels };
}

/** @deprecated Use encodeRgbaPngAlpha — kept for call sites that already import this name. */
export async function encodeRgbaPng(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): Promise<ArrayBuffer> {
  return encodeRgbaPngAlpha(rgba, width, height);
}

async function decodeSheetToRgba(
  bytes: ArrayBuffer,
  mimeType: string,
): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
  if (typeof createImageBitmap === "undefined") {
    throw new Error("createImageBitmap unavailable — cannot decode sticker sheet");
  }
  const blob = new Blob([bytes], { type: mimeType || "image/png" });
  const bitmap = await createImageBitmap(blob);
  try {
    if (typeof OffscreenCanvas === "undefined") {
      throw new Error("OffscreenCanvas unavailable — cannot decode sticker sheet");
    }
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2d context unavailable");
    ctx.drawImage(bitmap, 0, 0);
    const imageData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    return {
      data: imageData.data,
      width: bitmap.width,
      height: bitmap.height,
    };
  } finally {
    bitmap.close();
  }
}

export type EncodedStickerPackCrop = {
  label: string;
  cellIndex: number;
  bytes: ArrayBuffer;
  mimeType: "image/png";
};

/**
 * Decode a Gemini sheet, split into labeled transparent sticker PNGs.
 */
export async function splitStickerPackSheet(opts: {
  bytes: ArrayBuffer;
  mimeType: string;
  layout: StickerPackLayout;
  labels: string[];
}): Promise<
  | { ok: true; stickers: EncodedStickerPackCrop[]; failedLabels: string[] }
  | SplitStickerPackErr
> {
  let decoded: { data: Uint8ClampedArray; width: number; height: number };
  try {
    decoded = await decodeSheetToRgba(opts.bytes, opts.mimeType);
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "decode failed",
      failedLabels: opts.labels.slice(),
    };
  }

  const split = splitStickerPackRgba({
    data: decoded.data,
    width: decoded.width,
    height: decoded.height,
    layout: opts.layout,
    labels: opts.labels,
  });
  if (!split.ok) return split;

  try {
    const stickers: EncodedStickerPackCrop[] = [];
    for (const crop of split.stickers) {
      const bytes = await encodeRgbaPngAlpha(
        crop.rgba,
        crop.width,
        crop.height,
      );
      stickers.push({
        label: crop.label,
        cellIndex: crop.cellIndex,
        bytes,
        mimeType: "image/png",
      });
    }
    return { ok: true, stickers, failedLabels: split.failedLabels };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "png encode failed",
      failedLabels: opts.labels.slice(),
    };
  }
}

/** Test helper: paint a solid green sheet and stamp opaque rects into cells. */
export function paintSyntheticPackSheet(opts: {
  layout: StickerPackLayout;
  width: number;
  height: number;
  /** Cell indices that contain a subject blob. */
  occupiedCells: number[];
}): { data: Uint8ClampedArray; width: number; height: number } {
  const { layout, width, height } = opts;
  const data = new Uint8ClampedArray(width * height * 4);
  fillGreen(data);
  for (const cellIndex of opts.occupiedCells) {
    const rect = cellRect(layout, cellIndex, width, height);
    const cx = Math.floor((rect.x0 + rect.x1) / 2);
    const cy = Math.floor((rect.y0 + rect.y1) / 2);
    const rw = Math.max(4, Math.floor((rect.x1 - rect.x0) * 0.25));
    const rh = Math.max(4, Math.floor((rect.y1 - rect.y0) * 0.25));
    for (let y = cy - rh; y < cy + rh; y++) {
      for (let x = cx - rw; x < cx + rw; x++) {
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const i = (y * width + x) * 4;
        data[i] = 220;
        data[i + 1] = 40;
        data[i + 2] = 40;
        data[i + 3] = 255;
      }
    }
  }
  return { data, width, height };
}
