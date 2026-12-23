/**
 * Deterministic math & motion-graphics toolkit injected into every
 * procedural canvas overlay as `utils`.
 */

import { findFontFamily } from "../fonts/families";

export type CanvasImageSourceLike = CanvasImageSource;

export type CanvasRenderUtils = {
  clamp: (v: number, min: number, max: number) => number;
  lerp: (a: number, b: number, t: number) => number;
  easeOutCubic: (x: number) => number;
  easeInOutCubic: (x: number) => number;
  easeOutBack: (x: number) => number;
  rand: (seed: number) => number;
  noise: (x: number, y?: number) => number;
  beat: (t: number, bpm?: number) => number;
  hexToRgba: (hex: string, alpha?: number) => string;
  roundRect: (
    ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r?: number,
  ) => void;
  /**
   * Project media plate for drawImage. Host preloads bitmaps/stills for
   * mediaIds referenced via params.mediaId(s) or utils.getImage("id") literals.
   * Returns null when the asset is missing / not yet loaded.
   */
  getImage: (mediaId: string) => CanvasImageSourceLike | null;
  /**
   * CSS `ctx.font` string using a bundled editor face (Inter, Montserrat, …)
   * or a raw family name. Host loads those faces in preview/export workers.
   */
  font: (family: string, weight: number | string, sizePx: number) => string;
  /**
   * Stroke a polyline (or array of [x,y] / {x,y}) from 0–1 progress.
   * Use for self-drawing lines instead of measuring path length by hand.
   */
  strokeDraw: (
    ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
    pathOrPoints: unknown,
    progress: number,
  ) => void;
  /** Seconds since clip start. */
  localT: number;
  /** 0..1 progress through clip. */
  progress: number;
  /** 0..1 auto fade-in/out near clip edges. */
  fade: number;
  /**
   * Register an isolated canvas block. Factory receives resolved dep APIs.
   * Call from blocked programs; legacy bodies can ignore this.
   */
  block: (
    id: string,
    deps: string[],
    factory: (...deps: unknown[]) => unknown,
  ) => void;
  /**
   * Resolve blocks and draw those that export `draw()` (or are functions),
   * in the given order. Layout-only blocks resolve without drawing.
   */
  run: (order?: string[]) => void;
};

export function createCanvasUtils(base: {
  localT: number;
  progress: number;
  fade: number;
  images?: ReadonlyMap<string, CanvasImageSourceLike> | null;
}): CanvasRenderUtils {
  const clamp = (v: number, min: number, max: number) =>
    Math.max(min, Math.min(max, v));
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const rand = (seed: number) => {
    const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453123;
    return x - Math.floor(x);
  };
  const noise = (x: number, y = 0) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const a = rand(xi + yi * 57);
    const b = rand(xi + 1 + yi * 57);
    const c = rand(xi + (yi + 1) * 57);
    const d = rand(xi + 1 + (yi + 1) * 57);
    return lerp(lerp(a, b, u), lerp(c, d, u), v);
  };

  type BlockEntry = {
    deps: string[];
    factory: (...deps: unknown[]) => unknown;
    api: unknown;
    ready: boolean;
  };
  const blocks = new Map<string, BlockEntry>();

  const resolveBlock = (id: string, stack: string[]): unknown => {
    const entry = blocks.get(id);
    if (!entry) throw new Error(`Missing canvas block: ${id}`);
    if (entry.ready) return entry.api;
    if (stack.includes(id)) {
      throw new Error(`Circular canvas block dep: ${[...stack, id].join(" → ")}`);
    }
    const nextStack = [...stack, id];
    const depApis = entry.deps.map((dep) => resolveBlock(dep, nextStack));
    entry.api = entry.factory(...depApis);
    entry.ready = true;
    return entry.api;
  };

  return {
    clamp,
    lerp,
    easeOutCubic(x) {
      const c = clamp(x, 0, 1);
      return 1 - Math.pow(1 - c, 3);
    },
    easeInOutCubic(x) {
      const c = clamp(x, 0, 1);
      return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
    },
    easeOutBack(x) {
      const c = clamp(x, 0, 1);
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
    },
    rand,
    noise,
    beat(t, bpm = 120) {
      const phase = (t * (bpm / 60)) % 1;
      return Math.pow(1 - phase, 2.5);
    },
    hexToRgba(hex, alpha = 1) {
      if (!hex || typeof hex !== "string") {
        return `rgba(34,211,238,${alpha})`;
      }
      const clean = hex.replace("#", "");
      const full =
        clean.length === 3
          ? clean
              .split("")
              .map((ch) => ch + ch)
              .join("")
          : clean.padEnd(6, "0");
      const num = Number.parseInt(full, 16);
      if (!Number.isFinite(num)) return `rgba(34,211,238,${alpha})`;
      const r = (num >> 16) & 255;
      const g = (num >> 8) & 255;
      const b = num & 255;
      return `rgba(${r},${g},${b},${clamp(alpha, 0, 1)})`;
    },
    roundRect(ctx, x, y, w, h, r = 8) {
      const radius = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
      ctx.beginPath();
      ctx.moveTo(x + radius, y);
      ctx.arcTo(x + w, y, x + w, y + h, radius);
      ctx.arcTo(x + w, y + h, x, y + h, radius);
      ctx.arcTo(x, y + h, x, y, radius);
      ctx.arcTo(x, y, x + w, y, radius);
      ctx.closePath();
    },
    getImage(mediaId) {
      if (!mediaId || typeof mediaId !== "string") return null;
      const id = mediaId.trim();
      if (!id || !base.images) return null;
      return base.images.get(id) ?? null;
    },
    font(family, weight, sizePx) {
      const size = Number.isFinite(sizePx) ? Math.max(1, sizePx) : 16;
      const w =
        typeof weight === "number" || typeof weight === "string" ? weight : 400;
      const entry = findFontFamily(family);
      const stack = entry?.stack ?? (family || "sans-serif");
      return `${w} ${size}px ${stack}`;
    },
    strokeDraw(ctx, pathOrPoints, progress) {
      const t = clamp(Number(progress) || 0, 0, 1);
      const pts = canvasPoints(pathOrPoints);
      if (!pts || pts.length < 2) return;
      let total = 0;
      const lens: number[] = [];
      for (let i = 1; i < pts.length; i++) {
        const len = Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
        lens.push(len);
        total += len;
      }
      let remain = total * t;
      ctx.beginPath();
      ctx.moveTo(pts[0]![0], pts[0]![1]);
      for (let i = 0; i < lens.length; i++) {
        if (remain <= 0) break;
        const len = lens[i]!;
        const a = pts[i]!;
        const b = pts[i + 1]!;
        if (remain >= len) {
          ctx.lineTo(b[0], b[1]);
          remain -= len;
        } else {
          const u = remain / Math.max(len, 1e-6);
          ctx.lineTo(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u);
          remain = 0;
        }
      }
      ctx.stroke();
    },
    localT: base.localT,
    progress: base.progress,
    fade: base.fade,
    block(id, deps, factory) {
      if (!id || typeof id !== "string") {
        throw new Error("canvas block id is required");
      }
      if (typeof factory !== "function") {
        throw new Error(`canvas block ${id} factory must be a function`);
      }
      if (blocks.has(id)) {
        throw new Error(`Duplicate canvas block: ${id}`);
      }
      blocks.set(id, {
        deps: Array.isArray(deps) ? deps.map(String) : [],
        factory,
        api: null,
        ready: false,
      });
    },
    run(order) {
      const ids =
        Array.isArray(order) && order.length > 0
          ? order.map(String)
          : [...blocks.keys()];
      for (const id of ids) {
        const api = resolveBlock(id, []);
        if (typeof api === "function") {
          (api as () => void)();
          continue;
        }
        if (
          api &&
          typeof api === "object" &&
          typeof (api as { draw?: unknown }).draw === "function"
        ) {
          (api as { draw: () => void }).draw();
        }
      }
    },
  };
}

function canvasPoints(
  pathOrPoints: unknown,
): Array<[number, number]> | null {
  if (!Array.isArray(pathOrPoints) || pathOrPoints.length === 0) return null;
  const out: Array<[number, number]> = [];
  for (const item of pathOrPoints) {
    if (Array.isArray(item) && item.length >= 2) {
      out.push([Number(item[0]) || 0, Number(item[1]) || 0]);
      continue;
    }
    if (item && typeof item === "object" && "x" in item && "y" in item) {
      const p = item as { x: unknown; y: unknown };
      out.push([Number(p.x) || 0, Number(p.y) || 0]);
    }
  }
  return out.length > 0 ? out : null;
}

export function clipFade(
  localT: number,
  durationSec: number,
  fadeSec = 0.35,
): number {
  if (durationSec <= 0) return 1;
  const fade = Math.min(fadeSec, durationSec / 2);
  if (localT < fade) return Math.max(0, localT / fade);
  if (localT > durationSec - fade) {
    return Math.max(0, (durationSec - localT) / fade);
  }
  return 1;
}
