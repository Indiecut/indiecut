import type { ThreeClipParams } from "../project/types";
import { STARTER_THREE_CODE, STARTER_THREE_NAME } from "./threeStarter";

export const OLD_THREE_JSON_ERROR =
  "This Three.js clip uses the old scene format. Replace it with a Three.js program.";

export const DEFAULT_THREE_DURATION_MS = 8000;

export type ThreeProgramParams = ThreeClipParams["params"];

export function defaultThreeParams(
  partial?: Partial<ThreeProgramParams>,
): ThreeProgramParams {
  const next: ThreeProgramParams = {
    background: partial?.background === "studio" ? "studio" : "transparent",
  };
  if (partial) {
    for (const [key, value] of Object.entries(partial)) {
      if (value !== undefined) next[key] = value;
    }
  }
  next.background = next.background === "studio" ? "studio" : "transparent";
  return next;
}

export function isLegacyThreeJson(raw: unknown): boolean {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.code === "string" && obj.code.trim()) return false;
  return Boolean(
    obj.objects || obj.camera || obj.lights || obj.presetId || obj.skyColor,
  );
}

export function legacyThreeStub(
  raw?: Record<string, unknown> | null,
): ThreeClipParams {
  return {
    name: typeof raw?.name === "string" ? raw.name : "Three.js",
    code: "",
    params: defaultThreeParams({
      background: raw?.background === "studio" ? "studio" : "transparent",
    }),
    runtimeError: OLD_THREE_JSON_ERROR,
  };
}

export function normalizeThreeParams(
  raw?: Partial<ThreeClipParams> | null,
): ThreeClipParams {
  if (!raw) {
    return {
      name: STARTER_THREE_NAME,
      code: STARTER_THREE_CODE,
      params: defaultThreeParams(),
      runtimeError: null,
    };
  }
  if (isLegacyThreeJson(raw) || (!raw.code && raw.runtimeError === OLD_THREE_JSON_ERROR)) {
    return legacyThreeStub(raw as Record<string, unknown>);
  }
  return {
    name: typeof raw.name === "string" ? raw.name : undefined,
    code: typeof raw.code === "string" ? raw.code : "",
    params: defaultThreeParams(raw.params),
    runtimeError:
      typeof raw.runtimeError === "string"
        ? raw.runtimeError
        : raw.runtimeError === null
          ? null
          : undefined,
  };
}

export function starterThreeParams(): ThreeClipParams {
  return normalizeThreeParams({
    name: STARTER_THREE_NAME,
    code: STARTER_THREE_CODE,
    params: defaultThreeParams({ background: "transparent" }),
  });
}

export function isPlayableThreeProgram(params: ThreeClipParams | undefined): boolean {
  return Boolean(params?.code?.trim()) && params?.runtimeError !== OLD_THREE_JSON_ERROR;
}
