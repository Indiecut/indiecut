import type { CompositorLayerSource } from "../compositor/types";
import type { PreviewSeekLayer } from "../preview/previewWorkerProtocol";
import {
  collectCanvasImageMediaIds,
  resolveCanvasImageSourceMs,
} from "./canvasImageMedia";
import type { CanvasImageSourceLike } from "./canvasUtils";
import { rasterizeCanvasOverlay } from "./rasterizeCanvasOverlay";

function hashString(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/** Short draw-key fragment for a procedural canvas layer (code + params + time + images). */
export function canvasLayerFingerprint(layer: PreviewSeekLayer): string {
  const c = layer.canvas;
  if (!c) return "";
  const params = Object.keys(c.params)
    .sort()
    .map((k) => `${k}=${String(c.params[k])}`)
    .join("&");
  const mediaIds = collectCanvasImageMediaIds(c.code, c.params).join(",");
  const atMs = resolveCanvasImageSourceMs(c.params, layer.localMs ?? 0);
  return `${hashString(c.code)}:${hashString(params)}:${mediaIds}:${Math.round(atMs)}:${Math.round(layer.localMs ?? 0)}:${Math.round(layer.clipDurationMs ?? 0)}`;
}

/** Rasterize a canvas seek layer at layout resolution → compositor source (native placement). */
export function canvasLayerToSource(
  layer: PreviewSeekLayer,
  layoutWidth: number,
  layoutHeight: number,
  images?: ReadonlyMap<string, CanvasImageSourceLike> | null,
): CompositorLayerSource | null {
  if (!layer.canvas) return null;
  const localSec = Math.max(0, (layer.localMs ?? 0) / 1000);
  const raster = rasterizeCanvasOverlay({
    code: layer.canvas.code,
    params: layer.canvas.params,
    width: layoutWidth,
    height: layoutHeight,
    tSec: localSec,
    durSec: Math.max(0.001, (layer.clipDurationMs ?? 1000) / 1000),
    localTSec: localSec,
    images,
  });
  if (!raster) return null;
  return {
    frame: { canvas: raster.canvas, width: raster.width, height: raster.height },
    image: null,
    transform: layer.transform,
    transform3d: layer.transform3d,
    blendMode: layer.blendMode,
    opacity: layer.opacity,
    placement: "native",
    layoutSize: { width: raster.width, height: raster.height },
  };
}

export {
  collectCanvasImageMediaIds,
  resolveCanvasImageSourceMs,
} from "./canvasImageMedia";
