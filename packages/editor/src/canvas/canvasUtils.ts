/**
 * Deterministic math & motion-graphics toolkit injected into every
 * procedural canvas overlay as `utils`.
 */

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
  /** Seconds since clip start. */
  localT: number;
  /** 0..1 progress through clip. */
  progress: number;
  /** 0..1 auto fade-in/out near clip edges. */
  fade: number;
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
    localT: base.localT,
    progress: base.progress,
    fade: base.fade,
  };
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
