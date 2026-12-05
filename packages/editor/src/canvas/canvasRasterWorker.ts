/// <reference lib="webworker" />

import type { CanvasClipParams } from "../project/types";
import { compileCanvasCode } from "./compileCanvasCode";
import { clipFade, createCanvasUtils } from "./canvasUtils";

export type CanvasRasterRequest = {
  type: "raster";
  requestId: number;
  code: string;
  params: CanvasClipParams["params"];
  width: number;
  height: number;
  /** Global timeline time in seconds. */
  tSec: number;
  /** Clip duration in seconds. */
  durSec: number;
  /** Seconds since clip start. */
  localTSec: number;
};

export type CanvasRasterValidateRequest = {
  type: "validate";
  requestId: number;
  code: string;
  params: CanvasClipParams["params"];
};

export type CanvasRasterInbound =
  | CanvasRasterRequest
  | CanvasRasterValidateRequest;

export type CanvasRasterOutbound =
  | {
      type: "rastered";
      requestId: number;
      width: number;
      height: number;
      bitmap: ImageBitmap;
    }
  | {
      type: "validated";
      requestId: number;
      ok: boolean;
      error?: string;
    }
  | {
      type: "failure";
      requestId: number;
      error: string;
    };

const compiledCache = new Map<
  string,
  ReturnType<typeof compileCanvasCode>
>();

function getCompiled(code: string) {
  let fn = compiledCache.get(code);
  if (!fn) {
    fn = compileCanvasCode(code);
    // Only cache successful compiles so transient/bad code isn't sticky.
    if (!(fn instanceof Error)) {
      compiledCache.set(code, fn);
      if (compiledCache.size > 32) {
        const first = compiledCache.keys().next().value;
        if (first) compiledCache.delete(first);
      }
    }
  }
  return fn;
}

function handleValidate(msg: CanvasRasterValidateRequest): void {
  const fn = getCompiled(msg.code);
  if (fn instanceof Error) {
    post({
      type: "validated",
      requestId: msg.requestId,
      ok: false,
      error: fn.message,
    });
    return;
  }
  try {
    const canvas = new OffscreenCanvas(64, 36);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D context unavailable");
    const localT = 0.5;
    const dur = 3;
    const utils = createCanvasUtils({
      localT,
      progress: localT / dur,
      fade: clipFade(localT, dur),
    });
    fn(ctx, 64, 36, localT, dur, msg.params, utils);
    post({ type: "validated", requestId: msg.requestId, ok: true });
  } catch (err) {
    post({
      type: "validated",
      requestId: msg.requestId,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

async function handleRaster(msg: CanvasRasterRequest): Promise<void> {
  const fn = getCompiled(msg.code);
  if (fn instanceof Error) {
    post({
      type: "failure",
      requestId: msg.requestId,
      error: fn.message,
    });
    return;
  }
  const width = Math.max(2, Math.round(msg.width));
  const height = Math.max(2, Math.round(msg.height));
  const dur = Math.max(0.001, msg.durSec);
  const localT = Math.max(0, msg.localTSec);
  try {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D context unavailable");
    ctx.clearRect(0, 0, width, height);
    const utils = createCanvasUtils({
      localT,
      progress: Math.min(1, localT / dur),
      fade: clipFade(localT, dur),
    });
    fn(ctx, width, height, msg.tSec, dur, msg.params, utils);
    const bitmap = canvas.transferToImageBitmap();
    const response: CanvasRasterOutbound = {
      type: "rastered",
      requestId: msg.requestId,
      width,
      height,
      bitmap,
    };
    self.postMessage(response, [bitmap]);
  } catch (err) {
    post({
      type: "failure",
      requestId: msg.requestId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

function post(msg: CanvasRasterOutbound): void {
  self.postMessage(msg);
}

self.onmessage = (event: MessageEvent<CanvasRasterInbound>) => {
  const msg = event.data;
  if (!msg) return;
  if (msg.type === "validate") {
    handleValidate(msg);
    return;
  }
  if (msg.type === "raster") {
    void handleRaster(msg);
  }
};
