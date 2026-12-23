import * as THREE from "three";
import type { ThreeClipParams } from "../project/types";
import { lintThreeBlocks } from "./threeBlocks";
import { createThreeUtils, clipFade, type ThreeProgramUtils } from "./threeUtils";
import { defaultThreeParams } from "./threeProgram";

export type ThreeProgramFn = (
  THREE: typeof import("three"),
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  renderer: THREE.WebGLRenderer,
  w: number,
  h: number,
  t: number,
  dur: number,
  p: ThreeClipParams["params"],
  utils: ThreeProgramUtils,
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
  { re: /\brequestAnimationFrame\b/, reason: "requestAnimationFrame is forbidden" },
  { re: /https?:\/\//i, reason: "external URLs are forbidden" },
];

export function lintThreeCode(code: string): string | null {
  const body = code.trim();
  if (!body) return "code is empty";
  if (body.length > 120_000) return "code exceeds 120KB limit";
  for (const { re, reason } of FORBIDDEN_PATTERNS) {
    if (re.test(body)) return reason;
  }
  return lintThreeBlocks(body);
}

export function compileThreeCode(code: string): ThreeProgramFn | Error {
  const lint = lintThreeCode(code);
  if (lint) return new Error(lint);
  try {
    // eslint-disable-next-line no-new-func -- intentional: AI Three.js bodies
    const fn = new Function(
      "THREE",
      "scene",
      "camera",
      "renderer",
      "w",
      "h",
      "t",
      "dur",
      "p",
      "utils",
      `"use strict";\n${code}`,
    ) as ThreeProgramFn;
    return fn;
  } catch (err) {
    return err instanceof Error ? err : new Error(String(err));
  }
}

export function compileAndDryRunThree(
  code: string,
  params?: ThreeClipParams["params"],
): { ok: true; fn: ThreeProgramFn } | { ok: false; error: string } {
  const compiled = compileThreeCode(code);
  if (compiled instanceof Error) {
    return { ok: false, error: compiled.message };
  }
  try {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 100);
    const renderer = {
      setClearColor() {},
      setSize() {},
      render() {},
    } as unknown as THREE.WebGLRenderer;
    const p = defaultThreeParams(params);
    const utils = createThreeUtils({
      localT: 0.5,
      progress: 0.5 / 3,
      fade: clipFade(0.5, 3),
    });
    compiled(THREE, scene, camera, renderer, 64, 36, 0.5, 3, p, utils);
    const ctx = {
      THREE,
      scene,
      camera,
      renderer,
      w: 64,
      h: 36,
      t: 0.5,
      dur: 3,
      p,
      utils,
    };
    utils.setupAll(ctx);
    utils.updateAll(ctx);
    return { ok: true, fn: compiled };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function validateThreeCode(
  code: string,
  params?: ThreeClipParams["params"],
): Promise<{ ok: true } | { ok: false; error: string }> {
  const result = compileAndDryRunThree(code, params);
  return result.ok ? { ok: true } : result;
}
