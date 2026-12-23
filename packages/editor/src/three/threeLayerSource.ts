import type { CompositorLayerSource } from "../compositor/types";
import type { PreviewSeekLayer } from "../preview/previewWorkerProtocol";
import type { ThreeClipParams } from "../project/types";
import {
  getLastThreeRuntimeError,
  rasterizeThreeProgram,
  type ThreeRasterQuality,
} from "./rasterizeThreeProgram";

export { getLastThreeRuntimeError };
export type { ThreeRasterQuality };

export function rasterizeThreeOverlay(args: {
  params: ThreeClipParams;
  width: number;
  height: number;
  localMs: number;
  durationMs: number;
  quality?: ThreeRasterQuality;
}): { canvas: OffscreenCanvas; width: number; height: number } | null {
  return rasterizeThreeProgram({
    params: args.params,
    width: args.width,
    height: args.height,
    localMs: args.localMs,
    durationMs: args.durationMs,
    quality: args.quality,
  });
}

export function threeLayerFingerprint(
  layer: PreviewSeekLayer,
  quality?: ThreeRasterQuality,
): string {
  if (!layer.three) return "";
  return `three:${layer.three.params.code}|${JSON.stringify(layer.three.params.params)}|${Math.round(layer.three.localMs)}|${Math.round(layer.three.durationMs)}|${quality ?? "high"}`;
}

export function threeLayerToSource(
  layer: PreviewSeekLayer,
  layoutWidth: number,
  layoutHeight: number,
  quality: ThreeRasterQuality = "high",
): CompositorLayerSource | null {
  if (!layer.three) return null;
  const raster = rasterizeThreeOverlay({
    params: layer.three.params,
    width: layoutWidth,
    height: layoutHeight,
    localMs: layer.three.localMs,
    durationMs: layer.three.durationMs,
    quality,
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
    // Keep the clip sized to the project frame even when the draft plate is smaller.
    layoutSize: { width: layoutWidth, height: layoutHeight },
  };
}
