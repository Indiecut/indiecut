import type * as THREE from "three";
import { cloneThreeModel, getThreeImage } from "./threeAssets";

export type ThreeBlockApi = {
  setup?: (ctx: ThreeRuntimeCtx) => void;
  update?: (ctx: ThreeRuntimeCtx) => void;
};

export type ThreeRuntimeCtx = {
  THREE: typeof THREE;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  w: number;
  h: number;
  t: number;
  dur: number;
  p: Record<string, string | number | boolean>;
  utils: ThreeProgramUtils;
};

export type ThreeProgramUtils = {
  clamp: (v: number, min: number, max: number) => number;
  lerp: (a: number, b: number, t: number) => number;
  easeOutCubic: (x: number) => number;
  easeInOutCubic: (x: number) => number;
  easeOutBack: (x: number) => number;
  rand: (seed: number) => number;
  noise: (x: number, y?: number) => number;
  getImage: (mediaId: string) => CanvasImageSource | null;
  getModel: (mediaId: string) => THREE.Group | null;
  localT: number;
  progress: number;
  fade: number;
  block: (
    id: string,
    deps: string[],
    factory: (...deps: unknown[]) => unknown,
  ) => void;
  run: (order?: string[]) => void;
};

export function createThreeUtils(base: {
  localT: number;
  progress: number;
  fade: number;
}): ThreeProgramUtils & {
  setupAll: (ctx: ThreeRuntimeCtx) => void;
  updateAll: (ctx: ThreeRuntimeCtx) => void;
  setTime: (next: { localT: number; progress: number; fade: number }) => void;
  hasBlocks: () => boolean;
} {
  const time = {
    localT: base.localT,
    progress: base.progress,
    fade: base.fade,
  };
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
  let lastOrder: string[] = [];

  const resolveBlock = (id: string, stack: string[]): unknown => {
    const entry = blocks.get(id);
    if (!entry) throw new Error(`Missing three block: ${id}`);
    if (entry.ready) return entry.api;
    if (stack.includes(id)) {
      throw new Error(`Circular three block dep: ${[...stack, id].join(" → ")}`);
    }
    const nextStack = [...stack, id];
    const depApis = entry.deps.map((dep) => resolveBlock(dep, nextStack));
    entry.api = entry.factory(...depApis);
    entry.ready = true;
    return entry.api;
  };

  const resolveOrder = (order?: string[]) => {
    lastOrder =
      Array.isArray(order) && order.length > 0
        ? order.map(String)
        : [...blocks.keys()];
    return lastOrder.map((id) => resolveBlock(id, []));
  };

  const utils: ThreeProgramUtils & {
    setupAll: (ctx: ThreeRuntimeCtx) => void;
    updateAll: (ctx: ThreeRuntimeCtx) => void;
    setTime: (next: { localT: number; progress: number; fade: number }) => void;
    hasBlocks: () => boolean;
  } = {
    clamp,
    lerp,
    easeOutCubic: (x) => 1 - Math.pow(1 - x, 3),
    easeInOutCubic: (x) =>
      x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2,
    easeOutBack: (x) => {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
    },
    rand,
    noise,
    getImage: (mediaId) => getThreeImage(mediaId) ?? null,
    getModel: (mediaId) => cloneThreeModel(mediaId),
    get localT() {
      return time.localT;
    },
    get progress() {
      return time.progress;
    },
    get fade() {
      return time.fade;
    },
    setTime(next) {
      time.localT = next.localT;
      time.progress = next.progress;
      time.fade = next.fade;
    },
    hasBlocks() {
      return blocks.size > 0;
    },
    block(id, deps, factory) {
      if (!id || typeof id !== "string") {
        throw new Error("three block id is required");
      }
      if (typeof factory !== "function") {
        throw new Error(`three block ${id} factory must be a function`);
      }
      if (blocks.has(id)) {
        throw new Error(`Duplicate three block: ${id}`);
      }
      blocks.set(id, {
        deps: Array.isArray(deps) ? deps.map(String) : [],
        factory,
        api: null,
        ready: false,
      });
    },
    run(order) {
      resolveOrder(order);
    },
    setupAll(ctx) {
      for (const api of resolveOrder(lastOrder)) {
        if (api && typeof api === "object" && typeof (api as ThreeBlockApi).setup === "function") {
          (api as ThreeBlockApi).setup!(ctx);
        }
      }
    },
    updateAll(ctx) {
      for (const api of resolveOrder(lastOrder)) {
        if (api && typeof api === "object" && typeof (api as ThreeBlockApi).update === "function") {
          (api as ThreeBlockApi).update!(ctx);
        }
      }
    },
  };
  return utils;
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
