import * as THREE from "three";
import type { ThreeClipParams } from "../project/types";
import { threeAssetFingerprint } from "./threeAssets";
import { compileThreeCode, type ThreeProgramFn } from "./compileThreeCode";
import {
  defaultThreeParams,
  isPlayableThreeProgram,
  OLD_THREE_JSON_ERROR,
} from "./threeProgram";
import { clipFade, createThreeUtils } from "./threeUtils";

export type ThreeRasterQuality = "draft" | "high";

/** Preview draft long-edge cap. 1080p becomes 960×540; export stays full size. */
export const THREE_DRAFT_MAX_EDGE = 960;

type ThreeUtilsRuntime = ReturnType<typeof createThreeUtils>;

type Runtime = {
  renderer: THREE.WebGLRenderer;
  glCanvas: OffscreenCanvas;
  plate: OffscreenCanvas;
  plateCtx: OffscreenCanvasRenderingContext2D;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  width: number;
  height: number;
  quality: ThreeRasterQuality;
  fingerprint: string;
  fn: ThreeProgramFn | null;
  utils: ThreeUtilsRuntime | null;
  usesBlocks: boolean;
};

let runtime: Runtime | null = null;
let lastThreeRuntimeError: string | null = null;

export function getLastThreeRuntimeError(): string | null {
  return lastThreeRuntimeError;
}

export function threeRasterSize(
  width: number,
  height: number,
  quality: ThreeRasterQuality = "high",
): { width: number; height: number } {
  const w = Math.max(2, Math.round(width));
  const h = Math.max(2, Math.round(height));
  if (quality !== "draft") return { width: w, height: h };
  const scale = Math.min(1, THREE_DRAFT_MAX_EDGE / Math.max(w, h));
  return {
    width: Math.max(2, Math.round(w * scale)),
    height: Math.max(2, Math.round(h * scale)),
  };
}

function canUseWebGL(): boolean {
  return typeof OffscreenCanvas !== "undefined";
}

function disposeObject(obj: THREE.Object3D): void {
  obj.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) {
      for (const mat of material) mat.dispose();
    } else if (material) {
      material.dispose();
    }
  });
}

function clearScene(scene: THREE.Scene): void {
  while (scene.children.length > 0) {
    const child = scene.children[0]!;
    scene.remove(child);
    disposeObject(child);
  }
  scene.background = null;
  scene.fog = null;
  scene.environment = null;
}

function disposeRuntime(): void {
  if (!runtime) return;
  clearScene(runtime.scene);
  runtime.renderer.dispose();
  runtime = null;
}

function applyQualityFlags(
  renderer: THREE.WebGLRenderer,
  quality: ThreeRasterQuality,
): void {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = quality === "high";
  renderer.shadowMap.type =
    quality === "high" ? THREE.PCFSoftShadowMap : THREE.BasicShadowMap;
  renderer.setPixelRatio(1);
}

function ensureRuntime(
  width: number,
  height: number,
  quality: ThreeRasterQuality,
): Runtime | null {
  if (!canUseWebGL()) return null;
  const w = Math.max(2, Math.round(width));
  const h = Math.max(2, Math.round(height));
  if (runtime && runtime.quality !== quality) {
    disposeRuntime();
  }
  if (!runtime) {
    const glCanvas = new OffscreenCanvas(w, h);
    const renderer = new THREE.WebGLRenderer({
      canvas: glCanvas as unknown as HTMLCanvasElement,
      antialias: quality === "high",
      alpha: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
    });
    applyQualityFlags(renderer, quality);
    renderer.setSize(w, h, false);
    const plate = new OffscreenCanvas(w, h);
    const plateCtx = plate.getContext("2d");
    if (!plateCtx) return null;
    runtime = {
      renderer,
      glCanvas,
      plate,
      plateCtx,
      scene: new THREE.Scene(),
      camera: new THREE.PerspectiveCamera(42, w / h, 0.1, 100),
      width: w,
      height: h,
      quality,
      fingerprint: "",
      fn: null,
      utils: null,
      usesBlocks: false,
    };
  }
  if (runtime.width !== w || runtime.height !== h) {
    runtime.width = w;
    runtime.height = h;
    runtime.glCanvas.width = w;
    runtime.glCanvas.height = h;
    runtime.plate.width = w;
    runtime.plate.height = h;
    runtime.renderer.setSize(w, h, false);
    runtime.camera.aspect = w / h;
    runtime.camera.updateProjectionMatrix();
    runtime.fingerprint = "";
  }
  applyQualityFlags(runtime.renderer, quality);
  return runtime;
}

function applyHostClear(
  rt: Runtime,
  params: ThreeClipParams,
): void {
  const p = defaultThreeParams(params.params);
  const transparent = p.background !== "studio";
  if (transparent) {
    rt.scene.background = null;
    rt.renderer.setClearColor(0x000000, 0);
  } else {
    const sky = new THREE.Color(0x090b10);
    if (!rt.scene.background) rt.scene.background = sky;
    rt.renderer.setClearColor(
      rt.scene.background instanceof THREE.Color
        ? rt.scene.background
        : sky,
      1,
    );
  }
}

function makeCtx(
  rt: Runtime,
  t: number,
  dur: number,
  p: ThreeClipParams["params"],
  utils: ThreeUtilsRuntime,
) {
  return {
    THREE,
    scene: rt.scene,
    camera: rt.camera,
    renderer: rt.renderer,
    w: rt.width,
    h: rt.height,
    t,
    dur,
    p,
    utils,
  };
}

function rebuildProgram(
  rt: Runtime,
  args: {
    params: ThreeClipParams;
    t: number;
    dur: number;
    p: ThreeClipParams["params"];
    fingerprint: string;
  },
): boolean {
  const compiled = compileThreeCode(args.params.code);
  if (compiled instanceof Error) {
    lastThreeRuntimeError = compiled.message;
    return false;
  }
  clearScene(rt.scene);
  rt.camera = new THREE.PerspectiveCamera(
    42,
    rt.width / rt.height,
    0.1,
    100,
  );
  const utils = createThreeUtils({
    localT: args.t,
    progress: Math.min(1, args.t / args.dur),
    fade: clipFade(args.t, args.dur),
  });
  compiled(
    THREE,
    rt.scene,
    rt.camera,
    rt.renderer,
    rt.width,
    rt.height,
    args.t,
    args.dur,
    args.p,
    utils,
  );
  const ctx = makeCtx(rt, args.t, args.dur, args.p, utils);
  utils.setupAll(ctx);
  rt.fn = compiled;
  rt.utils = utils;
  rt.fingerprint = args.fingerprint;
  rt.usesBlocks = utils.hasBlocks();
  return true;
}

export function rasterizeThreeProgram(args: {
  params: ThreeClipParams;
  width: number;
  height: number;
  localMs: number;
  durationMs: number;
  quality?: ThreeRasterQuality;
}): { canvas: OffscreenCanvas; width: number; height: number } | null {
  lastThreeRuntimeError = args.params.runtimeError ?? null;
  if (!isPlayableThreeProgram(args.params)) {
    lastThreeRuntimeError =
      args.params.runtimeError ??
      (args.params.code ? lastThreeRuntimeError : OLD_THREE_JSON_ERROR);
    return null;
  }
  try {
    const quality = args.quality === "draft" ? "draft" : "high";
    const size = threeRasterSize(args.width, args.height, quality);
    const rt = ensureRuntime(size.width, size.height, quality);
    if (!rt) return null;
    const fingerprint = `${args.params.code}|${JSON.stringify(args.params.params)}|${threeAssetFingerprint()}|${rt.width}x${rt.height}|${quality}`;
    const t = Math.max(0, args.localMs) / 1000;
    const dur = Math.max(0.001, args.durationMs / 1000);
    const p = defaultThreeParams(args.params.params);

    const stale =
      rt.fingerprint !== fingerprint || !rt.fn || !rt.utils || !rt.usesBlocks;
    if (stale) {
      if (!rebuildProgram(rt, { params: args.params, t, dur, p, fingerprint })) {
        rt.fingerprint = "";
        rt.fn = null;
        rt.utils = null;
        rt.usesBlocks = false;
        return null;
      }
    } else {
      rt.utils!.setTime({
        localT: t,
        progress: Math.min(1, t / dur),
        fade: clipFade(t, dur),
      });
    }

    const utils = rt.utils!;
    const ctx = makeCtx(rt, t, dur, p, utils);
    utils.updateAll(ctx);
    applyHostClear(rt, args.params);
    rt.camera.updateProjectionMatrix();
    rt.renderer.render(rt.scene, rt.camera);
    rt.plateCtx.clearRect(0, 0, rt.width, rt.height);
    rt.plateCtx.drawImage(rt.glCanvas, 0, 0);
    const copy = new OffscreenCanvas(rt.width, rt.height);
    const copyCtx = copy.getContext("2d");
    if (!copyCtx) return null;
    copyCtx.drawImage(rt.plate, 0, 0);
    lastThreeRuntimeError = null;
    return { canvas: copy, width: rt.width, height: rt.height };
  } catch (err) {
    lastThreeRuntimeError = err instanceof Error ? err.message : String(err);
    console.warn("Three.js raster failed", err);
    if (runtime) {
      runtime.fingerprint = "";
      runtime.fn = null;
      runtime.utils = null;
      runtime.usesBlocks = false;
    }
    return null;
  }
}
