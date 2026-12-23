import type { CanvasClipParams } from "../project/types";
import { lintCanvasBlocks } from "./canvasBlocks";
import { clipFade, createCanvasUtils } from "./canvasUtils";

export type CanvasRenderFn = (
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  dur: number,
  p: CanvasClipParams["params"],
  utils: ReturnType<typeof createCanvasUtils>,
) => void;

const FORBIDDEN_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /\bMath\.random\s*\(/, reason: "Math.random is forbidden (use utils.rand)" },
  { re: /\bfetch\s*\(/, reason: "fetch is forbidden" },
  { re: /\bXMLHttpRequest\b/, reason: "XMLHttpRequest is forbidden" },
  { re: /\bimportScripts\s*\(/, reason: "importScripts is forbidden" },
  { re: /\beval\s*\(/, reason: "eval is forbidden" },
  { re: /\bFunction\s*\(/, reason: "Function constructor is forbidden" },
  { re: /\bdocument\b/, reason: "document is forbidden" },
  { re: /\bwindow\b/, reason: "window is forbidden" },
  { re: /\bglobalThis\b/, reason: "globalThis is forbidden" },
  { re: /\bself\b\s*\./, reason: "self. is forbidden" },
  { re: /https?:\/\//i, reason: "external URLs are forbidden" },
];

export function lintCanvasCode(code: string): string | null {
  const body = code.trim();
  if (!body) return "code is empty";
  if (body.length > 80_000) return "code exceeds 80KB limit";
  for (const { re, reason } of FORBIDDEN_PATTERNS) {
    if (re.test(body)) return reason;
  }
  const blocks = lintCanvasBlocks(body);
  if (blocks) return blocks;
  return null;
}

export function compileCanvasCode(code: string): CanvasRenderFn | Error {
  const lint = lintCanvasCode(code);
  if (lint) return new Error(lint);
  try {
    // eslint-disable-next-line no-new-func -- intentional: AI/preset canvas bodies
    const fn = new Function(
      "ctx",
      "w",
      "h",
      "t",
      "dur",
      "p",
      "utils",
      `"use strict";\n${code}`,
    ) as CanvasRenderFn;
    return fn;
  } catch (err) {
    return err instanceof Error ? err : new Error(String(err));
  }
}

export type DryRunResult =
  | { ok: true; fn: CanvasRenderFn }
  | { ok: false; error: string };

/**
 * Compile + dry-run on a tiny OffscreenCanvas. Call from worker or main
 * (when OffscreenCanvas is available).
 */
export function compileAndDryRun(
  code: string,
  params: CanvasClipParams["params"],
): DryRunResult {
  const compiled = compileCanvasCode(code);
  if (compiled instanceof Error) {
    return { ok: false, error: compiled.message };
  }
  try {
    const canvas = new OffscreenCanvas(64, 36);
    const ctx = canvas.getContext("2d");
    if (!ctx) return { ok: false, error: "2D context unavailable" };
    const localT = 0.5;
    const dur = 3;
    const utils = createCanvasUtils({
      localT,
      progress: localT / dur,
      fade: clipFade(localT, dur),
    });
    compiled(ctx, 64, 36, localT, dur, params, utils);
    return { ok: true, fn: compiled };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function defaultCanvasParams(
  partial?: Partial<CanvasClipParams["params"]>,
): CanvasClipParams["params"] {
  const next: CanvasClipParams["params"] = {
    text: partial?.text ?? "OVERLAY",
    color: partial?.color ?? "#22d3ee",
    speed: typeof partial?.speed === "number" ? partial.speed : 1,
    intensity:
      typeof partial?.intensity === "number" ? partial.intensity : 1,
    scale: typeof partial?.scale === "number" ? partial.scale : 1,
  };
  if (partial) {
    for (const [key, value] of Object.entries(partial)) {
      if (value !== undefined) next[key] = value;
    }
  }
  return next;
}
