import { computeFittedRect } from "../compositor/transform";
import type { AspectRatio, ResolutionMode } from "./types";

const DEFAULT_LONG_EDGE = 1920;
const ASPECT_MATCH_EPSILON = 0.005;
const PRESET_ASPECT_TOLERANCE = 0.02;

const PRESET_ASPECTS: ReadonlyArray<{ label: string; w: number; h: number }> = [
  { label: "16:9", w: 16, h: 9 },
  { label: "9:16", w: 9, h: 16 },
  { label: "1:1", w: 1, h: 1 },
];

/** TikTok-ish UI safe insets as fractions of the active canvas. */
export const SAFE_ZONE_INSETS = {
  top: 0.12,
  right: 0.05,
  bottom: 0.18,
  left: 0.05,
} as const;

export type ProjectCanvasInput = {
  width: number;
  height: number;
  aspectRatio: AspectRatio;
  resolutionMode?: ResolutionMode;
};

export type ProjectSizeInput = {
  aspectRatio?: AspectRatio;
  width?: number;
  height?: number;
  resolutionMode?: ResolutionMode;
};

export type ProjectSize = {
  width: number;
  height: number;
  aspectRatio: AspectRatio;
};

export type ProjectCanvasCoordSpace = {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
};

export type ProjectCanvasSafeZone = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};

export type ResolvedProjectCanvas = {
  /** Project width × height (the layout / export frame). */
  layoutWidth: number;
  layoutHeight: number;
  /** Active canvas for `aspectRatio`, contain-fitted inside the layout. */
  canvasWidth: number;
  canvasHeight: number;
  /** Top-left of the active canvas in layout coords (0 when matched). */
  offsetX: number;
  offsetY: number;
  /** Canvas-centered coordinate bounds (pixels, origin at canvas center). */
  coordSpace: ProjectCanvasCoordSpace;
  /** Safe-area insets in layout/canvas pixels (TikTok-ish chrome). */
  safeZone: ProjectCanvasSafeZone;
  aspectMatched: boolean;
};

function isPositiveFinite(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n > 0;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) {
    [x, y] = [y, x % y];
  }
  return x || 1;
}

function toEven(n: number): number {
  return Math.max(2, Math.round(n / 2) * 2);
}

/** Parse "16:9", "9:16", "1:1", "16/9", or a decimal w/h ratio (e.g. "1.777"). */
export function parseAspectRatio(
  aspect: string,
): { w: number; h: number } | null {
  if (typeof aspect !== "string") return null;
  const raw = aspect.trim();
  if (!raw) return null;

  const pair = /^(\d+(?:\.\d+)?)\s*[:/xX]\s*(\d+(?:\.\d+)?)$/.exec(raw);
  if (pair) {
    const w = Number(pair[1]);
    const h = Number(pair[2]);
    return isPositiveFinite(w) && isPositiveFinite(h) ? { w, h } : null;
  }

  if (/^\d*\.?\d+$/.test(raw)) {
    const ratio = Number(raw);
    return isPositiveFinite(ratio) ? { w: ratio, h: 1 } : null;
  }

  return null;
}

export function longEdgeForResolutionMode(
  mode: ResolutionMode,
  fallbackLongEdge = DEFAULT_LONG_EDGE,
): number {
  switch (mode) {
    case "720p":
      return 1280;
    case "1080p":
      return 1920;
    case "2k":
      return 2560;
    default:
      return isPositiveFinite(fallbackLongEdge)
        ? fallbackLongEdge
        : DEFAULT_LONG_EDGE;
  }
}

/**
 * Pixel size for an aspect ratio at a resolution mode.
 * Non-square: long edge = mode long edge. Square: side = short edge of 16:9
 * at that mode (1080 @ 1080p).
 */
export function sizeForAspectAndMode(
  aspectRatio: string,
  resolutionMode: ResolutionMode,
  fallbackLongEdge = DEFAULT_LONG_EDGE,
): { width: number; height: number } {
  const longEdge = longEdgeForResolutionMode(resolutionMode, fallbackLongEdge);
  const parsed = parseAspectRatio(aspectRatio) ?? { w: 16, h: 9 };
  const ratio = parsed.w / parsed.h;

  if (Math.abs(ratio - 1) < 1e-6) {
    const side = toEven((longEdge * 9) / 16);
    return { width: side, height: side };
  }
  if (ratio > 1) {
    return { width: toEven(longEdge), height: toEven(longEdge / ratio) };
  }
  return { width: toEven(longEdge * ratio), height: toEven(longEdge) };
}

export function resolveProjectCanvas(
  project: ProjectCanvasInput,
): ResolvedProjectCanvas {
  const layoutWidth = isPositiveFinite(project.width) ? project.width : 1920;
  const layoutHeight = isPositiveFinite(project.height) ? project.height : 1080;
  const parsed = parseAspectRatio(project.aspectRatio);

  let canvasWidth = layoutWidth;
  let canvasHeight = layoutHeight;
  let offsetX = 0;
  let offsetY = 0;
  let aspectMatched = true;

  if (parsed) {
    const targetRatio = parsed.w / parsed.h;
    const layoutRatio = layoutWidth / layoutHeight;
    aspectMatched =
      Math.abs(layoutRatio - targetRatio) / targetRatio < ASPECT_MATCH_EPSILON;

    if (!aspectMatched) {
      const fitted = computeFittedRect(
        parsed.w,
        parsed.h,
        layoutWidth,
        layoutHeight,
        "contain",
      );
      if (fitted) {
        canvasWidth = Math.round(fitted.drawW);
        canvasHeight = Math.round(fitted.drawH);
        offsetX = (layoutWidth - canvasWidth) / 2;
        offsetY = (layoutHeight - canvasHeight) / 2;
      } else {
        aspectMatched = true;
      }
    }
  }

  return {
    layoutWidth,
    layoutHeight,
    canvasWidth,
    canvasHeight,
    offsetX,
    offsetY,
    coordSpace: {
      xMin: -canvasWidth / 2,
      xMax: canvasWidth / 2,
      yMin: -canvasHeight / 2,
      yMax: canvasHeight / 2,
    },
    safeZone: {
      top: Math.round(canvasHeight * SAFE_ZONE_INSETS.top),
      right: Math.round(canvasWidth * SAFE_ZONE_INSETS.right),
      bottom: Math.round(canvasHeight * SAFE_ZONE_INSETS.bottom),
      left: Math.round(canvasWidth * SAFE_ZONE_INSETS.left),
    },
    aspectMatched,
  };
}

function aspectLabelForSize(width: number, height: number): AspectRatio {
  const ratio = width / height;
  let best: { label: string; err: number } | null = null;
  for (const preset of PRESET_ASPECTS) {
    const target = preset.w / preset.h;
    const err = Math.abs(ratio - target) / target;
    if (!best || err < best.err) best = { label: preset.label, err };
  }
  if (best && best.err <= PRESET_ASPECT_TOLERANCE) return best.label;

  const d = gcd(width, height);
  return `${width / d}:${height / d}`;
}

/**
 * If `width`×`height` disagree with `aspectRatio`, rewrite pixels for the
 * active ratio (keeps resolutionMode / long edge). No-op when already matched.
 */
export function alignProjectSizeToAspect(
  project: ProjectCanvasInput,
): ProjectSize {
  const resolved = resolveProjectCanvas(project);
  if (resolved.aspectMatched) {
    return {
      width: resolved.layoutWidth,
      height: resolved.layoutHeight,
      aspectRatio: project.aspectRatio,
    };
  }
  const size = sizeForAspectAndMode(
    project.aspectRatio,
    project.resolutionMode ?? "adapted",
    Math.max(resolved.layoutWidth, resolved.layoutHeight),
  );
  return { ...size, aspectRatio: project.aspectRatio };
}

/**
 * Merge a partial project size patch into `current`, keeping width, height and
 * aspectRatio consistent.
 * - aspectRatio changed → w/h rewritten via sizeForAspectAndMode (resolutionMode
 *   sets size, so it wins over explicit w/h when both change).
 * - only w/h changed → aspectRatio snaps to 16:9 | 9:16 | 1:1 or a reduced `w:h`.
 * - only resolutionMode changed → resized for fixed modes; "adapted" keeps size.
 */
export function normalizeProjectSize(
  partial: ProjectSizeInput,
  current: ProjectCanvasInput,
): ProjectSize {
  const resolutionMode =
    partial.resolutionMode ?? current.resolutionMode ?? "adapted";
  const nextWidth = isPositiveFinite(partial.width)
    ? Math.round(partial.width)
    : current.width;
  const nextHeight = isPositiveFinite(partial.height)
    ? Math.round(partial.height)
    : current.height;

  const aspectChanged =
    typeof partial.aspectRatio === "string" &&
    partial.aspectRatio !== current.aspectRatio;
  const sizeChanged =
    nextWidth !== current.width || nextHeight !== current.height;
  const modeChanged =
    partial.resolutionMode !== undefined &&
    partial.resolutionMode !== current.resolutionMode;

  const fallbackLongEdge = Math.max(nextWidth, nextHeight);

  if (aspectChanged && parseAspectRatio(partial.aspectRatio!)) {
    const size = sizeForAspectAndMode(
      partial.aspectRatio!,
      resolutionMode,
      fallbackLongEdge,
    );
    return { ...size, aspectRatio: partial.aspectRatio! };
  }

  if (sizeChanged) {
    return {
      width: nextWidth,
      height: nextHeight,
      aspectRatio: aspectLabelForSize(nextWidth, nextHeight),
    };
  }

  if (modeChanged && resolutionMode !== "adapted") {
    const size = sizeForAspectAndMode(
      current.aspectRatio,
      resolutionMode,
      fallbackLongEdge,
    );
    return { ...size, aspectRatio: current.aspectRatio };
  }

  return {
    width: current.width,
    height: current.height,
    aspectRatio: current.aspectRatio,
  };
}
