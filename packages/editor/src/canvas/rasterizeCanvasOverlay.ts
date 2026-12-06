import type { CanvasClipParams } from "../project/types";
import { compileCanvasCode } from "./compileCanvasCode";
import {
  clipFade,
  createCanvasUtils,
  type CanvasImageSourceLike,
} from "./canvasUtils";

const compiledCache = new Map<string, ReturnType<typeof compileCanvasCode>>();

function getCompiled(code: string) {
  let fn = compiledCache.get(code);
  if (!fn) {
    fn = compileCanvasCode(code);
    if (!(fn instanceof Error)) {
      compiledCache.set(code, fn);
      if (compiledCache.size > 48) {
        const first = compiledCache.keys().next().value;
        if (first) compiledCache.delete(first);
      }
    }
  }
  return fn;
}

/**
 * Trusted sync rasterizer for preview/export workers.
 * AI code is lint-gated; compiled bodies only receive ctx + utils.
 * Pass `images` so utils.getImage(mediaId) can draw project media.
 */
export function rasterizeCanvasOverlay(args: {
  code: string;
  params: CanvasClipParams["params"];
  width: number;
  height: number;
  tSec: number;
  durSec: number;
  localTSec: number;
  images?: ReadonlyMap<string, CanvasImageSourceLike> | null;
}): { canvas: OffscreenCanvas; width: number; height: number } | null {
  const fn = getCompiled(args.code);
  if (fn instanceof Error) return null;

  const width = Math.max(2, Math.round(args.width));
  const height = Math.max(2, Math.round(args.height));
  const dur = Math.max(0.001, args.durSec);
  const localT = Math.max(0, args.localTSec);

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.clearRect(0, 0, width, height);
  const utils = createCanvasUtils({
    localT,
    progress: Math.min(1, localT / dur),
    fade: clipFade(localT, dur),
    images: args.images ?? null,
  });
  try {
    fn(ctx, width, height, args.tSec, dur, args.params, utils);
  } catch {
    return null;
  }
  return { canvas, width, height };
}

export function invalidateCanvasCompileCache(code?: string): void {
  if (code) compiledCache.delete(code);
  else compiledCache.clear();
}
