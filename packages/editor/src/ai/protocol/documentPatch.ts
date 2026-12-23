import {
  type AnimatablePath,
  clearAnimatableKeyframes,
  frameEpsilonMs,
  getAnimatable,
  makeKeyframe,
  setAnimatableOnClip,
  staticAnimatable,
} from "../../engine/animatable";
import { DEFAULT_TRANSITION_DURATION_MS } from "../../engine/editPoints";
import { normalizeClipMasksInput } from "../../project/maskDefaults";
import { normalizeProjectSize } from "../../project/resolveProjectCanvas";
import type {
  AnimatableProperty,
  CaptionDisplayOptions,
  CaptionProps,
  Clip,
  FilterClipParams,
  EffectClipParams,
  Track,
  TransitionParams,
  ThreeClipParams,
} from "../../project/types";
import {
  isLegacyThreeJson,
  legacyThreeStub,
  normalizeThreeParams,
  OLD_THREE_JSON_ERROR,
} from "../../three/threeProgram";
import {
  applyThreeBlockPatch,
  removeThreeBlock,
  setThreeBlockOrder,
} from "../../three/threeBlocks";
import { compileThreeCode } from "../../three/compileThreeCode";
import { writeMediaNotes, writeProjectNotes } from "../../media/mediaNotes";
import {
  applyCanvasBlockPatch,
  lintCanvasBlocks,
  removeCanvasBlock,
  setCanvasBlockOrder,
} from "../../canvas/canvasBlocks";
import { compileCanvasCode } from "../../canvas/compileCanvasCode";
import { getEditorStore } from "../../store/editorStore";
import { getCapability } from "../catalog/register";
import {
  applyToBatch,
  assertEditable,
  isToolResult,
  mergeAnimation,
  mergeStickerStyle,
  mergeText,
  resolveClipId,
  setBlendMode,
} from "../tools/clipHelpers";
import {
  markBatchDirty,
  type MutationBatch,
  type ProjectHeaderSnapshot,
} from "../tools/mutationBatch";
import type { ToolResult } from "../tools/types";
import { resolveOpsInput, resolveOpsInputAsync } from "./opsInput";

const TRANSITION_PRESET_ALIASES: Record<string, string> = {
  dissolve: "cross_dissolve",
  crossdissolve: "cross_dissolve",
  "cross-dissolve": "cross_dissolve",
  fade: "fade_to_black",
  fadeblack: "fade_to_black",
  "fade-to-black": "fade_to_black",
};

function normalizeTransitionPresetId(raw: string): string {
  const key = raw.trim().toLowerCase().replace(/\s+/g, "");
  return TRANSITION_PRESET_ALIASES[key] ?? raw.trim();
}

function toAnimNumber(
  value: unknown,
  fallback: number,
): AnimatableProperty<number> {
  if (typeof value === "number" && Number.isFinite(value)) {
    return staticAnimatable(value);
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    if (typeof obj.staticValue === "number") {
      return {
        staticValue: obj.staticValue,
        keyframes: Array.isArray(obj.keyframes)
          ? (obj.keyframes as AnimatableProperty<number>["keyframes"])
          : [],
      };
    }
  }
  return staticAnimatable(fallback);
}

function normalizeTransitionValue(
  value: unknown,
  existing?: TransitionParams,
): TransitionParams | ToolResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {
      ok: false,
      summary:
        "transition must be { presetId, durationMs? }. See inspect kind=transitions.",
      data: { error: "invalid_transition" },
    };
  }
  const obj = value as Record<string, unknown>;
  const rawId =
    typeof obj.presetId === "string"
      ? obj.presetId
      : typeof obj.type === "string"
        ? obj.type
        : existing?.presetId;
  if (!rawId) {
    return {
      ok: false,
      summary:
        "transition.presetId is required (e.g. cross_dissolve). Not type: dissolve.",
      data: { error: "missing_presetId" },
    };
  }
  const presetId = normalizeTransitionPresetId(rawId);
  const durationMs =
    typeof obj.durationMs === "number" && Number.isFinite(obj.durationMs)
      ? Math.max(1, Math.round(obj.durationMs))
      : (existing?.durationMs ?? DEFAULT_TRANSITION_DURATION_MS);
  const next: TransitionParams = {
    presetId,
    durationMs,
    category: existing?.category,
    direction:
      obj.direction === "left" ||
      obj.direction === "right" ||
      obj.direction === "up" ||
      obj.direction === "down"
        ? obj.direction
        : existing?.direction,
    intensity:
      typeof obj.intensity === "number" ? obj.intensity : existing?.intensity,
  };
  return next;
}

function normalizeFilterValue(
  value: unknown,
  existing?: FilterClipParams,
): FilterClipParams | ToolResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {
      ok: false,
      summary: "filter must be { lutId, strength? }. See inspect kind=filters.",
      data: { error: "invalid_filter" },
    };
  }
  const obj = value as Record<string, unknown>;
  const lutId =
    typeof obj.lutId === "string"
      ? obj.lutId
      : existing?.lutId;
  if (!lutId) {
    return {
      ok: false,
      summary: "filter.lutId is required",
      data: { error: "missing_lutId" },
    };
  }
  return {
    lutId,
    lutPath: typeof obj.lutPath === "string" ? obj.lutPath : existing?.lutPath,
    strength: toAnimNumber(
      obj.strength !== undefined ? obj.strength : existing?.strength,
      1,
    ),
    category:
      typeof obj.category === "string"
        ? (obj.category as FilterClipParams["category"])
        : existing?.category,
  };
}

function normalizeEffectValue(
  value: unknown,
  existing?: EffectClipParams,
): EffectClipParams | ToolResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {
      ok: false,
      summary:
        "effect must be { effectId, intensity? }. See inspect kind=effects.",
      data: { error: "invalid_effect" },
    };
  }
  const obj = value as Record<string, unknown>;
  const effectId =
    typeof obj.effectId === "string" ? obj.effectId : existing?.effectId;
  if (!effectId) {
    return {
      ok: false,
      summary: "effect.effectId is required",
      data: { error: "missing_effectId" },
    };
  }
  return {
    effectId,
    intensity: toAnimNumber(
      obj.intensity !== undefined ? obj.intensity : existing?.intensity,
      1,
    ),
  };
}

const PROJECT_PATHS = new Set<keyof ProjectHeaderSnapshot>([
  "title",
  "fps",
  "width",
  "height",
  "resolutionMode",
  "aspectRatio",
  "colorSpace",
  "playheadMs",
]);

const CLIP_SET_PATH_PREFIXES = [
  "text.",
  "transform.",
  "transform3d.",
  "opacity",
  "blendMode",
  "animation",
  "stickerStyle",
  "adjust.",
  "audio.",
  "speed",
  "reversed",
  "crop",
  "removeBg",
  "masks",
  "masksEnabled",
  "filter",
  "effect",
  "transition",
  "muteAudio",
] as const;

const ANIM_PATHS = new Set<string>([
  "transform.x",
  "transform.y",
  "transform.scaleX",
  "transform.scaleY",
  "transform.rotation",
  "transform3d.rotateX",
  "transform3d.rotateY",
  "transform3d.rotateZ",
  "transform3d.z",
  "transform3d.perspective",
  "opacity",
  "adjust.brightness",
  "adjust.contrast",
  "adjust.saturation",
  "adjust.hue",
  "audio.volumeDb",
  "filter.strength",
  "effect.intensity",
]);

function isAllowedClipPath(path: string): boolean {
  if (path === "opacity" || path === "blendMode" || path === "animation") {
    return true;
  }
  if (path === "stickerStyle" || path === "speed" || path === "reversed") {
    return true;
  }
  if (path === "crop" || path === "removeBg" || path === "masksEnabled") {
    return true;
  }
  if (path === "filter" || path === "effect" || path === "transition") {
    return true;
  }
  if (path === "transition.durationMs") return true;
  if (path === "muteAudio" || path === "masks") return true;
  // masks.<id>.<leaf> including masks.<id>.points.<i>.x|y
  if (path.startsWith("masks.")) return true;
  if (path === "caption" || path.startsWith("caption.")) return true;
  if (path === "canvas" || path.startsWith("canvas.")) return true;
  if (path === "three" || path.startsWith("three.")) return true;
  return CLIP_SET_PATH_PREFIXES.some(
    (p) => p.endsWith(".") && path.startsWith(p),
  );
}

function capabilityHint(path: string): string {
  if (path.startsWith("text")) return "clip.text";
  if (path.startsWith("transform3d")) return "clip.transform3d";
  if (path.startsWith("transform")) return "clip.transform";
  if (path === "opacity") return "clip.opacity";
  if (path.startsWith("animation")) return "clip.animation";
  if (path.startsWith("adjust")) return "clip.adjust";
  if (path.startsWith("audio")) return "clip.audio";
  if (path.startsWith("removeBg")) return "clip.removeBg";
  if (path.startsWith("mask")) return "clip.masks";
  if (path.startsWith("filter")) return "clip.filter";
  if (path.startsWith("effect")) return "clip.effect";
  if (path.startsWith("transition")) return "clip.transition";
  if (path.startsWith("caption")) return "captions.style";
  if (path.startsWith("canvas")) return "clip.canvas";
  if (path.startsWith("three")) return "clip.three";
  return "capabilities_list";
}

function parseAnimatableValue(
  value: unknown,
): AnimatableProperty<number> | number | ToolResult {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    if (typeof obj.staticValue === "number") {
      return {
        staticValue: obj.staticValue,
        keyframes: Array.isArray(obj.keyframes)
          ? (obj.keyframes as AnimatableProperty<number>["keyframes"])
          : [],
      };
    }
  }
  return {
    ok: false,
    summary: "Animatable value must be a number or { staticValue, keyframes }",
    data: { error: "invalid_animatable" },
  };
}

function applyAnimatableLeaf(
  clip: Clip,
  animPath: AnimatablePath,
  value: unknown,
): Clip | ToolResult {
  const parsed = parseAnimatableValue(value);
  if (isToolResult(parsed)) return parsed;
  if (typeof parsed === "number") {
    const patch = setAnimatableOnClip(clip, animPath, staticAnimatable(parsed));
    return { ...clip, ...patch };
  }
  const patch = setAnimatableOnClip(clip, animPath, parsed);
  return { ...clip, ...patch };
}

function setNestedText(clip: Clip, field: string, value: unknown): Clip | ToolResult {
  const merged = mergeText(clip.text, { [field]: value });
  if (isToolResult(merged)) return merged;
  return { ...clip, text: merged };
}

function setClipPath(
  clip: Clip,
  path: string,
  value: unknown,
): Clip | ToolResult {
  if (!isAllowedClipPath(path)) {
    return {
      ok: false,
      summary: `Unknown path: ${path}. Call capability_describe on ${capabilityHint(path)}.`,
      data: {
        error: "unknown_path",
        path,
        hint: capabilityHint(path),
      },
    };
  }

  if (path.startsWith("text.")) {
    return setNestedText(clip, path.slice("text.".length), value);
  }
  if (path === "text" && value && typeof value === "object") {
    const merged = mergeText(clip.text, value as Record<string, unknown>);
    if (isToolResult(merged)) return merged;
    return { ...clip, text: merged };
  }

  if (path.startsWith("transform.")) {
    const leaf = path.slice("transform.".length);
    const animPath = `transform.${leaf}` as AnimatablePath;
    if (!ANIM_PATHS.has(animPath)) {
      return {
        ok: false,
        summary: `Unknown transform leaf: ${leaf}`,
        data: { error: "unknown_path", path },
      };
    }
    return applyAnimatableLeaf(clip, animPath, value);
  }

  if (path.startsWith("transform3d.")) {
    const leaf = path.slice("transform3d.".length);
    const animPath = `transform3d.${leaf}` as AnimatablePath;
    if (!ANIM_PATHS.has(animPath)) {
      return {
        ok: false,
        summary: `Unknown transform3d leaf: ${leaf}`,
        data: { error: "unknown_path", path },
      };
    }
    return applyAnimatableLeaf(clip, animPath, value);
  }

  if (path === "opacity") {
    return applyAnimatableLeaf(clip, "opacity", value);
  }

  if (path === "blendMode") {
    if (typeof value !== "string") {
      return {
        ok: false,
        summary: "blendMode must be a string",
        data: { error: "invalid_type", path },
      };
    }
    return setBlendMode(clip, value);
  }

  if (path === "animation" || path.startsWith("animation.")) {
    const patch =
      path === "animation"
        ? (value as Record<string, unknown>)
        : { [path.slice("animation.".length)]: value };
    if (!patch || typeof patch !== "object") {
      return {
        ok: false,
        summary: "animation patch must be an object",
        data: { error: "invalid_type", path },
      };
    }
    const merged = mergeAnimation(clip.animation, patch);
    if (isToolResult(merged)) return merged;
    return { ...clip, animation: merged };
  }

  if (path === "stickerStyle") {
    if (!value || typeof value !== "object") {
      return {
        ok: false,
        summary: "stickerStyle must be an object",
        data: { error: "invalid_type", path },
      };
    }
    return mergeStickerStyle(clip, value as Record<string, unknown>);
  }

  if (path.startsWith("adjust.")) {
    const leaf = path.slice("adjust.".length);
    const animPath = `adjust.${leaf}` as AnimatablePath;
    if (!ANIM_PATHS.has(animPath)) {
      return {
        ok: false,
        summary: `Unknown adjust leaf: ${leaf}`,
        data: { error: "unknown_path", path },
      };
    }
    return applyAnimatableLeaf(clip, animPath, value);
  }

  if (path === "audio" || path.startsWith("audio.")) {
    if (path === "audio.volumeDb" || path === "audio") {
      if (path === "audio.volumeDb") {
        return applyAnimatableLeaf(clip, "audio.volumeDb", value);
      }
      if (value && typeof value === "object") {
        const obj = value as Record<string, unknown>;
        let next = clip;
        if ("volumeDb" in obj) {
          const applied = applyAnimatableLeaf(next, "audio.volumeDb", obj.volumeDb);
          if (isToolResult(applied)) return applied;
          next = applied;
        }
        const audio = { ...(next.audio ?? {}) };
        if (typeof obj.fadeInMs === "number") audio.fadeInMs = obj.fadeInMs;
        if (typeof obj.fadeOutMs === "number") audio.fadeOutMs = obj.fadeOutMs;
        if (typeof obj.pitchSemitones === "number") {
          audio.pitchSemitones = obj.pitchSemitones;
        }
        return { ...next, audio };
      }
    }
    if (
      path === "audio.fadeInMs" ||
      path === "audio.fadeOutMs" ||
      path === "audio.pitchSemitones"
    ) {
      const key = path.slice("audio.".length);
      if (typeof value !== "number") {
        return {
          ok: false,
          summary: `${path} must be a number`,
          data: { error: "invalid_type", path },
        };
      }
      return {
        ...clip,
        audio: { ...(clip.audio ?? {}), [key]: value },
      };
    }
  }

  if (path === "speed") {
    if (typeof value === "number" && Number.isFinite(value)) {
      return {
        ...clip,
        speed: { mode: "constant", constant: value },
      };
    }
    if (value && typeof value === "object") {
      return { ...clip, speed: value as Clip["speed"] };
    }
    return {
      ok: false,
      summary: "speed must be a number (constant) or SpeedCurve object",
      data: { error: "invalid_type", path },
    };
  }

  if (path === "reversed") {
    if (typeof value !== "boolean") {
      return {
        ok: false,
        summary: "reversed must be a boolean",
        data: { error: "invalid_type", path },
      };
    }
    return { ...clip, reversed: value };
  }

  if (path === "muteAudio") {
    if (typeof value !== "boolean") {
      return {
        ok: false,
        summary: "muteAudio must be a boolean",
        data: { error: "invalid_type", path },
      };
    }
    return { ...clip, muteAudio: value };
  }

  if (path === "masksEnabled") {
    if (typeof value !== "boolean") {
      return {
        ok: false,
        summary: "masksEnabled must be a boolean",
        data: { error: "invalid_type", path },
      };
    }
    return { ...clip, masksEnabled: value };
  }

  if (path === "removeBg" || path.startsWith("removeBg.")) {
    const base = clip.removeBg ?? {
      enabled: false,
      color: {
        keyColor: [0, 255, 0] as [number, number, number],
        tolerance: 0.35,
        softness: 0.15,
        spill: 0.4,
        choke: 0,
      },
    };
    if (path === "removeBg" && value && typeof value === "object") {
      return {
        ...clip,
        removeBg: { ...base, ...(value as typeof base) },
      };
    }
    if (path === "removeBg.enabled" && typeof value === "boolean") {
      return { ...clip, removeBg: { ...base, enabled: value } };
    }
    if (path === "removeBg.color" && value && typeof value === "object") {
      return {
        ...clip,
        removeBg: {
          ...base,
          color: { ...base.color, ...(value as object) },
        },
      };
    }
  }

  if (path === "crop" && value && typeof value === "object") {
    return { ...clip, crop: value as Clip["crop"] };
  }

  if (path === "masks" && Array.isArray(value)) {
    if (value.length === 0) {
      const next = { ...clip };
      delete next.masks;
      return next;
    }
    const project = getEditorStore().project;
    const normalized = normalizeClipMasksInput(value, {
      layoutW: project.width,
      layoutH: project.height,
    });
    if (!normalized) {
      return {
        ok: false,
        summary:
          "masks must be an array of mask objects with type (circle|rectangle|split|filmstrip|stars|heart|text|custom). For custom, include points: [{x,y},...] in ±0.5 space (min 3). Numeric leaves may be bare numbers; keyframe vertices via masks.<id>.points.<i>.x|y.",
        data: { error: "invalid_masks" },
      };
    }
    // Applying masks should make them visible unless explicitly disabled earlier
    // in the same batch (masksEnabled set after this op still wins).
    return {
      ...clip,
      masks: normalized,
      masksEnabled: clip.masksEnabled ?? true,
    };
  }

  if (path.startsWith("masks.") && path.split(".").length >= 3) {
    // masks.<id>.<leaf> as animatable
    const animPath = path as AnimatablePath;
    return applyAnimatableLeaf(clip, animPath, value);
  }

  if (path === "filter") {
    const normalized = normalizeFilterValue(value, clip.filter);
    if (isToolResult(normalized)) return normalized;
    return { ...clip, filter: normalized };
  }
  if (path === "effect") {
    const normalized = normalizeEffectValue(value, clip.effect);
    if (isToolResult(normalized)) return normalized;
    return { ...clip, effect: normalized };
  }
  if (path === "transition") {
    const normalized = normalizeTransitionValue(value, clip.transition);
    if (isToolResult(normalized)) return normalized;
    return { ...clip, transition: normalized };
  }
  if (path === "transition.durationMs") {
    if (!clip.transition) {
      return {
        ok: false,
        summary: "Set transition (with presetId) before transition.durationMs",
        data: { error: "no_transition" },
      };
    }
    if (typeof value !== "number" || !Number.isFinite(value)) {
      return {
        ok: false,
        summary: "transition.durationMs must be a number",
        data: { error: "invalid_type", path },
      };
    }
    return {
      ...clip,
      transition: {
        ...clip.transition,
        durationMs: Math.max(1, Math.round(value)),
      },
    };
  }
  if (path === "filter.strength") {
    return applyAnimatableLeaf(clip, "filter.strength", value);
  }
  if (path === "effect.intensity") {
    return applyAnimatableLeaf(clip, "effect.intensity", value);
  }

  if (path === "caption" || path.startsWith("caption.")) {
    if (!clip.caption) {
      return {
        ok: false,
        summary: "caption.* requires an existing caption clip",
        data: { error: "not_caption_clip" },
      };
    }
    if (path === "caption.cues" && Array.isArray(value)) {
      return {
        ...clip,
        caption: {
          ...clip.caption,
          cues: value as NonNullable<Clip["caption"]>["cues"],
        },
      };
    }
    if (path === "caption.style" && value && typeof value === "object") {
      return {
        ...clip,
        caption: {
          ...clip.caption,
          style: {
            ...clip.caption.style,
            ...(value as CaptionProps["style"]),
          },
        },
      };
    }
    if (path.startsWith("caption.style.") && typeof value !== "undefined") {
      const leaf = path.slice("caption.style.".length);
      return {
        ...clip,
        caption: {
          ...clip.caption,
          style: {
            ...clip.caption.style,
            [leaf]: value,
          } as CaptionProps["style"],
        },
      };
    }
    if (path === "caption.display" && value && typeof value === "object") {
      const prev = clip.caption.display;
      return {
        ...clip,
        caption: {
          ...clip.caption,
          display: {
            ...(prev ?? {
              displayStyle: "full",
              wordHighlight: false,
              backgroundColor: "#000000",
              backgroundAlpha: 0,
              highlightColor: "#facc15",
              highlightBackgroundColor: "#000000",
              highlightBackgroundAlpha: 0,
              highlightZoom: false,
              highlightEnergyZoom: false,
            }),
            ...(value as Partial<CaptionDisplayOptions>),
          },
        },
      };
    }
    if (path.startsWith("caption.display.") && typeof value !== "undefined") {
      const leaf = path.slice("caption.display.".length);
      const prev = clip.caption.display ?? {
        displayStyle: "full" as const,
        wordHighlight: false,
        backgroundColor: "#000000",
        backgroundAlpha: 0,
        highlightColor: "#facc15",
        highlightBackgroundColor: "#000000",
        highlightBackgroundAlpha: 0,
        highlightZoom: false,
        highlightEnergyZoom: false,
      };
      return {
        ...clip,
        caption: {
          ...clip.caption,
          display: { ...prev, [leaf]: value },
        },
      };
    }
    if (path === "caption.position") {
      if (value !== "top" && value !== "bottom" && value !== "center") {
        return {
          ok: false,
          summary: "caption.position must be top|bottom|center",
          data: { error: "invalid_type", path },
        };
      }
      return {
        ...clip,
        caption: { ...clip.caption, position: value },
      };
    }
    if (
      path === "caption.offsetX" ||
      path === "caption.offsetY" ||
      path === "caption.wrapWidth" ||
      path === "caption.speed"
    ) {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        return {
          ok: false,
          summary: `${path} must be a number`,
          data: { error: "invalid_type", path },
        };
      }
      const key = path.slice("caption.".length) as
        | "offsetX"
        | "offsetY"
        | "wrapWidth"
        | "speed";
      return {
        ...clip,
        caption: { ...clip.caption, [key]: value },
      };
    }
  }

  if (path === "canvas" || path.startsWith("canvas.")) {
    if (!clip.canvas) {
      return {
        ok: false,
        summary: "canvas.* requires an existing canvas clip",
        data: { error: "not_canvas_clip" },
      };
    }
    if (path === "canvas" && value && typeof value === "object") {
      const obj = value as Record<string, unknown>;
      return {
        ...clip,
        canvas: {
          ...clip.canvas,
          ...(typeof obj.name === "string" ? { name: obj.name } : {}),
          ...(typeof obj.category === "string"
            ? { category: obj.category }
            : {}),
          ...(typeof obj.code === "string" ? { code: obj.code } : {}),
          ...(obj.params && typeof obj.params === "object"
            ? {
                params: {
                  ...clip.canvas.params,
                  ...(obj.params as typeof clip.canvas.params),
                },
              }
            : {}),
          runtimeError: null,
        },
      };
    }
    if (path === "canvas.code") {
      if (typeof value !== "string") {
        return {
          ok: false,
          summary: "canvas.code must be a string",
          data: { error: "invalid_type", path },
        };
      }
      const blockLint = lintCanvasBlocks(value);
      if (blockLint) {
        return {
          ok: false,
          summary: blockLint,
          data: { error: "canvas_blocks", path },
        };
      }
      const compiled = compileCanvasCode(value);
      if (compiled instanceof Error) {
        return {
          ok: false,
          summary: compiled.message,
          data: { error: "canvas_compile", path },
        };
      }
      return {
        ...clip,
        canvas: { ...clip.canvas, code: value, runtimeError: null },
      };
    }
    if (path === "canvas.name" || path === "canvas.category") {
      if (typeof value !== "string") {
        return {
          ok: false,
          summary: `${path} must be a string`,
          data: { error: "invalid_type", path },
        };
      }
      const key = path === "canvas.name" ? "name" : "category";
      return {
        ...clip,
        canvas: { ...clip.canvas, [key]: value },
      };
    }
    if (path === "canvas.params" && value && typeof value === "object") {
      return {
        ...clip,
        canvas: {
          ...clip.canvas,
          params: {
            ...clip.canvas.params,
            ...(value as typeof clip.canvas.params),
          },
        },
      };
    }
    if (path.startsWith("canvas.params.")) {
      const leaf = path.slice("canvas.params.".length);
      if (
        typeof value !== "string" &&
        typeof value !== "number" &&
        typeof value !== "boolean"
      ) {
        return {
          ok: false,
          summary: `${path} must be string|number|boolean`,
          data: { error: "invalid_type", path },
        };
      }
      return {
        ...clip,
        canvas: {
          ...clip.canvas,
          params: { ...clip.canvas.params, [leaf]: value },
        },
      };
    }
    if (path === "canvas.blockOrder") {
      if (!Array.isArray(value) || value.some((id) => typeof id !== "string")) {
        return {
          ok: false,
          summary: "canvas.blockOrder must be a string array of block ids",
          data: { error: "invalid_type", path },
        };
      }
      const ordered = setCanvasBlockOrder(
        clip.canvas.code,
        value as string[],
      );
      if (!ordered.ok) {
        return {
          ok: false,
          summary: ordered.error,
          data: { error: "canvas_block_order", path },
        };
      }
      const compiled = compileCanvasCode(ordered.code);
      if (compiled instanceof Error) {
        return {
          ok: false,
          summary: compiled.message,
          data: { error: "canvas_compile", path },
        };
      }
      return {
        ...clip,
        canvas: { ...clip.canvas, code: ordered.code, runtimeError: null },
      };
    }
    if (path.startsWith("canvas.block.")) {
      const blockId = path.slice("canvas.block.".length).trim();
      let code = "";
      let expectedHash: string | undefined;
      if (typeof value === "string") {
        code = value;
      } else if (value && typeof value === "object" && !Array.isArray(value)) {
        const obj = value as Record<string, unknown>;
        if (typeof obj.code !== "string") {
          return {
            ok: false,
            summary: `${path} needs { code, expectedHash? } or a code string`,
            data: { error: "invalid_type", path },
          };
        }
        code = obj.code;
        if (typeof obj.expectedHash === "string") expectedHash = obj.expectedHash;
      } else {
        return {
          ok: false,
          summary: `${path} needs { code, expectedHash? } or a code string`,
          data: { error: "invalid_type", path },
        };
      }
      const patched = applyCanvasBlockPatch(clip.canvas.code, {
        blockId,
        code,
        expectedHash,
      });
      if (!patched.ok) {
        return {
          ok: false,
          summary: patched.error,
          data: { error: "canvas_block_patch", path, blockId },
        };
      }
      const compiled = compileCanvasCode(patched.code);
      if (compiled instanceof Error) {
        return {
          ok: false,
          summary: compiled.message,
          data: { error: "canvas_compile", path, blockId },
        };
      }
      return {
        ...clip,
        canvas: { ...clip.canvas, code: patched.code, runtimeError: null },
      };
    }
  }

  if (path === "three" || path.startsWith("three.")) {
    if (!clip.three) {
      return {
        ok: false,
        summary: "three.* requires an existing three clip",
        data: { error: "not_three_clip" },
      };
    }
    const current = normalizeThreeParams(clip.three);
    if (path === "three") {
      if (!value || typeof value !== "object") {
        return {
          ok: false,
          summary: "three must be an object",
          data: { error: "invalid_type", path },
        };
      }
      if (isLegacyThreeJson(value)) {
        return { ...clip, three: legacyThreeStub(value as Record<string, unknown>) };
      }
      const next = normalizeThreeParams({
        ...current,
        ...(value as Partial<ThreeClipParams>),
      });
      if (next.runtimeError === OLD_THREE_JSON_ERROR) {
        return { ...clip, three: next };
      }
      if (next.code) {
        const compiled = compileThreeCode(next.code);
        if (compiled instanceof Error) {
          return {
            ok: false,
            summary: compiled.message,
            data: { error: "three_compile", path },
          };
        }
      }
      return { ...clip, three: { ...next, runtimeError: null } };
    }
    if (path === "three.name") {
      if (typeof value !== "string") {
        return {
          ok: false,
          summary: "three.name must be a string",
          data: { error: "invalid_type", path },
        };
      }
      return { ...clip, three: { ...current, name: value } };
    }
    if (path === "three.code") {
      if (typeof value !== "string") {
        return {
          ok: false,
          summary: "three.code must be a string",
          data: { error: "invalid_type", path },
        };
      }
      const compiled = compileThreeCode(value);
      if (compiled instanceof Error) {
        return {
          ok: false,
          summary: compiled.message,
          data: { error: "three_compile", path },
        };
      }
      return {
        ...clip,
        three: { ...current, code: value, runtimeError: null },
      };
    }
    if (path === "three.params" && value && typeof value === "object") {
      return {
        ...clip,
        three: {
          ...current,
          params: {
            ...current.params,
            ...(value as typeof current.params),
            background:
              (value as { background?: string }).background === "studio" ||
              current.params.background === "studio"
                ? ((value as { background?: string }).background === "transparent"
                    ? "transparent"
                    : (value as { background?: string }).background === "studio"
                      ? "studio"
                      : current.params.background)
                : "transparent",
          },
        },
      };
    }
    if (path === "three.params.background" || path === "three.background") {
      if (value !== "transparent" && value !== "studio") {
        return {
          ok: false,
          summary: "three.params.background must be transparent or studio",
          data: { error: "invalid_type", path },
        };
      }
      return {
        ...clip,
        three: {
          ...current,
          params: { ...current.params, background: value },
        },
      };
    }
    if (path.startsWith("three.params.")) {
      const leaf = path.slice("three.params.".length);
      if (
        typeof value !== "string" &&
        typeof value !== "number" &&
        typeof value !== "boolean"
      ) {
        return {
          ok: false,
          summary: `${path} must be string|number|boolean`,
          data: { error: "invalid_type", path },
        };
      }
      return {
        ...clip,
        three: {
          ...current,
          params: { ...current.params, [leaf]: value },
        },
      };
    }
    if (path === "three.blockOrder") {
      if (!Array.isArray(value) || value.some((id) => typeof id !== "string")) {
        return {
          ok: false,
          summary: "three.blockOrder must be a string array of block ids",
          data: { error: "invalid_type", path },
        };
      }
      const ordered = setThreeBlockOrder(current.code, value as string[]);
      if (!ordered.ok) {
        return {
          ok: false,
          summary: ordered.error,
          data: { error: "three_block_order", path },
        };
      }
      const compiled = compileThreeCode(ordered.code);
      if (compiled instanceof Error) {
        return {
          ok: false,
          summary: compiled.message,
          data: { error: "three_compile", path },
        };
      }
      return {
        ...clip,
        three: { ...current, code: ordered.code, runtimeError: null },
      };
    }
    if (path.startsWith("three.block.")) {
      const blockId = path.slice("three.block.".length).trim();
      let code = "";
      let expectedHash: string | undefined;
      if (typeof value === "string") {
        code = value;
      } else if (value && typeof value === "object" && !Array.isArray(value)) {
        const obj = value as Record<string, unknown>;
        if (typeof obj.code !== "string") {
          return {
            ok: false,
            summary: `${path} needs { code, expectedHash? } or a code string`,
            data: { error: "invalid_type", path },
          };
        }
        code = obj.code;
        if (typeof obj.expectedHash === "string") expectedHash = obj.expectedHash;
      } else {
        return {
          ok: false,
          summary: `${path} needs { code, expectedHash? } or a code string`,
          data: { error: "invalid_type", path },
        };
      }
      const patched = applyThreeBlockPatch(current.code, {
        blockId,
        code,
        expectedHash,
      });
      if (!patched.ok) {
        return {
          ok: false,
          summary: patched.error,
          data: { error: "three_block_patch", path, blockId },
        };
      }
      const compiled = compileThreeCode(patched.code);
      if (compiled instanceof Error) {
        return {
          ok: false,
          summary: compiled.message,
          data: { error: "three_compile", path, blockId },
        };
      }
      return {
        ...clip,
        three: { ...current, code: patched.code, runtimeError: null },
      };
    }
    return {
      ok: false,
      summary: `Unhandled path: ${path}. Call capability_describe on clip.three.`,
      data: { error: "unknown_path", path, hint: "clip.three" },
    };
  }

  return {
    ok: false,
    summary: `Unhandled path: ${path}. Call capability_describe on ${capabilityHint(path)}.`,
    data: { error: "unknown_path", path, hint: capabilityHint(path) },
  };
}

function unsetClipPath(clip: Clip, path: string): Clip | ToolResult {
  if (path === "animation") {
    const next = { ...clip };
    delete next.animation;
    return next;
  }
  if (path === "removeBg") {
    const next = { ...clip };
    delete next.removeBg;
    return next;
  }
  if (path === "masks") {
    const next = { ...clip };
    delete next.masks;
    return next;
  }
  if (path.startsWith("three.block.") && clip.three) {
    const blockId = path.slice("three.block.".length).trim();
    const removed = removeThreeBlock(clip.three.code, blockId);
    if (!removed.ok) {
      return {
        ok: false,
        summary: removed.error,
        data: { error: "three_block_remove", path, blockId },
      };
    }
    const compiled = compileThreeCode(removed.code);
    if (compiled instanceof Error) {
      return {
        ok: false,
        summary: compiled.message,
        data: { error: "three_compile", path, blockId },
      };
    }
    return {
      ...clip,
      three: { ...clip.three, code: removed.code, runtimeError: null },
    };
  }
  if (path.startsWith("canvas.block.") && clip.canvas) {
    const blockId = path.slice("canvas.block.".length).trim();
    const removed = removeCanvasBlock(clip.canvas.code, blockId);
    if (!removed.ok) {
      return {
        ok: false,
        summary: removed.error,
        data: { error: "canvas_block_remove", path, blockId },
      };
    }
    const compiled = compileCanvasCode(removed.code);
    if (compiled instanceof Error) {
      return {
        ok: false,
        summary: compiled.message,
        data: { error: "canvas_compile", path, blockId },
      };
    }
    return {
      ...clip,
      canvas: { ...clip.canvas, code: removed.code, runtimeError: null },
    };
  }
  return {
    ok: false,
    summary: `Cannot unset path: ${path}`,
    data: { error: "unset_unsupported", path },
  };
}

function applyKeyframeOp(
  batch: MutationBatch,
  op: Record<string, unknown>,
): ToolResult {
  const kind = op.op;
  const resolved = resolveClipId(op, batch.tracks);
  if ("error" in resolved) return resolved.error;
  const editable = assertEditable(batch.tracks, resolved.clipId);
  if (isToolResult(editable)) return editable;

  const animPathRaw = typeof op.animPath === "string" ? op.animPath : "";
  if (!animPathRaw) {
    return {
      ok: false,
      summary: "animPath is required for keyframe ops",
      data: { error: "missing_animPath" },
    };
  }
  const animPath = animPathRaw as AnimatablePath;
  const fps = getEditorStore().project.fps;
  let clip = editable.clip;

  if (kind === "keyframe.set") {
    if (typeof op.value !== "number" || !Number.isFinite(op.value)) {
      return {
        ok: false,
        summary: "keyframe.set requires numeric value",
        data: { error: "invalid_value" },
      };
    }
    const timeOffsetMs =
      typeof op.timeOffsetMs === "number" && Number.isFinite(op.timeOffsetMs)
        ? Math.max(0, op.timeOffsetMs)
        : 0;
    const eps = frameEpsilonMs(fps);
    const prop =
      getAnimatable(clip, animPath) ?? staticAnimatable(op.value);
    const near = prop.keyframes.find(
      (k) => Math.abs(k.timeOffsetMs - timeOffsetMs) <= eps,
    );
    let nextProp: typeof prop;
    if (near) {
      nextProp = {
        staticValue: prop.staticValue,
        keyframes: prop.keyframes.map((k) =>
          k.id === near.id
            ? { ...k, value: op.value as number, timeOffsetMs }
            : k,
        ),
      };
    } else {
      nextProp = {
        staticValue: prop.staticValue,
        keyframes: [...prop.keyframes, makeKeyframe(timeOffsetMs, op.value)],
      };
    }
    const easing =
      typeof op.easing === "string"
        ? op.easing
        : typeof op.easingPresetId === "string"
          ? op.easingPresetId
          : null;
    if (easing) {
      nextProp = {
        ...nextProp,
        keyframes: nextProp.keyframes.map((k) =>
          Math.abs(k.timeOffsetMs - timeOffsetMs) <= eps
            ? {
                ...k,
                easingPresetId: easing as typeof k.easingPresetId,
              }
            : k,
        ),
      };
    }
    clip = { ...clip, ...setAnimatableOnClip(clip, animPath, nextProp) };
    return applyToBatch(
      batch,
      resolved.clipId,
      clip,
      `Keyframe ${animPath} @ ${Math.round(timeOffsetMs)}ms on ${resolved.clipId}`,
    );
  }

  if (kind === "keyframe.clear") {
    const timeOffsetMs =
      typeof op.timeOffsetMs === "number" && Number.isFinite(op.timeOffsetMs)
        ? op.timeOffsetMs
        : 0;
    const prop = getAnimatable(clip, animPath);
    if (!prop) {
      return {
        ok: false,
        summary: `No animatable at ${animPath}`,
        data: { error: "no_property", animPath },
      };
    }
    const eps = frameEpsilonMs(fps);
    const keys = prop.keyframes.filter(
      (k) => Math.abs(k.timeOffsetMs - timeOffsetMs) > eps,
    );
    const nextProp = { ...prop, keyframes: keys };
    clip = { ...clip, ...setAnimatableOnClip(clip, animPath, nextProp) };
    return applyToBatch(
      batch,
      resolved.clipId,
      clip,
      `Cleared keyframe ${animPath} @ ${Math.round(timeOffsetMs)}ms`,
    );
  }

  if (kind === "keyframe.clearAll") {
    const patch = clearAnimatableKeyframes(clip, animPath, 0);
    clip = { ...clip, ...patch };
    return applyToBatch(
      batch,
      resolved.clipId,
      clip,
      `Cleared all keyframes on ${animPath}`,
    );
  }

  return {
    ok: false,
    summary: `Unknown keyframe op: ${String(kind)}`,
    data: { error: "unknown_op", op: kind },
  };
}

function applyProjectOp(
  batch: MutationBatch,
  op: Record<string, unknown>,
): ToolResult {
  const path = typeof op.path === "string" ? op.path : "";
  if (path === "notes") {
    const value = op.op === "unset" ? "" : op.value;
    const written = writeProjectNotes(value);
    markBatchDirty(
      batch,
      written.item.hasNotes ? "Set project notes" : "Cleared project notes",
    );
    return {
      ok: true,
      summary: written.item.hasNotes ? "Set project notes" : "Cleared project notes",
      data: {
        ok: true,
        target: "project",
        path,
        notes: written.item.notes,
        openTasks: written.item.openTasks,
        openCount: written.item.openCount,
        doneCount: written.item.doneCount,
      },
      mutated: true,
    };
  }
  if (!PROJECT_PATHS.has(path as keyof ProjectHeaderSnapshot)) {
    return {
      ok: false,
      summary: `Unknown project path: ${path}. Call capability_describe on project.spec or project.notes.`,
      data: { error: "unknown_path", path, hint: "project.spec" },
    };
  }
  if (op.op === "unset") {
    return {
      ok: false,
      summary: "Cannot unset project fields",
      data: { error: "unset_unsupported", path },
    };
  }
  const key = path as keyof ProjectHeaderSnapshot;
  batch.projectPatch[key] = op.value as never;

  // Keep width/height/aspectRatio consistent when any size field changes.
  if (
    key === "aspectRatio" ||
    key === "width" ||
    key === "height" ||
    key === "resolutionMode"
  ) {
    const store = getEditorStore();
    const current = {
      width: (batch.projectPatch.width as number | undefined) ?? store.project.width,
      height:
        (batch.projectPatch.height as number | undefined) ?? store.project.height,
      aspectRatio:
        (batch.projectPatch.aspectRatio as string | undefined) ??
        store.project.aspectRatio,
      resolutionMode:
        (batch.projectPatch.resolutionMode as
          | ProjectHeaderSnapshot["resolutionMode"]
          | undefined) ?? store.project.resolutionMode,
    };
    const normalized = normalizeProjectSize(
      {
        aspectRatio:
          key === "aspectRatio"
            ? (op.value as string)
            : (batch.projectPatch.aspectRatio as string | undefined),
        width:
          key === "width"
            ? (op.value as number)
            : (batch.projectPatch.width as number | undefined),
        height:
          key === "height"
            ? (op.value as number)
            : (batch.projectPatch.height as number | undefined),
        resolutionMode:
          key === "resolutionMode"
            ? (op.value as ProjectHeaderSnapshot["resolutionMode"])
            : (batch.projectPatch.resolutionMode as
                | ProjectHeaderSnapshot["resolutionMode"]
                | undefined),
      },
      current,
    );
    batch.projectPatch.width = normalized.width;
    batch.projectPatch.height = normalized.height;
    batch.projectPatch.aspectRatio = normalized.aspectRatio;
  }

  markBatchDirty(batch, `Set project.${path}`);
  return {
    ok: true,
    summary: `Set project.${path}`,
    data: {
      ok: true,
      target: "project",
      path,
      value: op.value,
      width: batch.projectPatch.width,
      height: batch.projectPatch.height,
      aspectRatio: batch.projectPatch.aspectRatio,
    },
    mutated: true,
  };
}

function applySessionOp(
  batch: MutationBatch,
  op: Record<string, unknown>,
): ToolResult {
  const path = typeof op.path === "string" ? op.path : "";
  if (path !== "selection") {
    return {
      ok: false,
      summary: `Unknown session path: ${path}. Use path=selection.`,
      data: { error: "unknown_path", path, hint: "session.selection" },
    };
  }
  if (op.op === "unset" || op.value === null) {
    batch.selectionClipIds = [];
    markBatchDirty(batch, "Cleared selection");
    return {
      ok: true,
      summary: "Cleared selection",
      data: { ok: true, clipIds: [] },
      mutated: true,
    };
  }
  if (!Array.isArray(op.value) || !op.value.every((v) => typeof v === "string")) {
    return {
      ok: false,
      summary: "selection value must be string[]",
      data: { error: "invalid_type", path },
    };
  }
  batch.selectionClipIds = op.value as string[];
  markBatchDirty(batch, `Selected ${batch.selectionClipIds.length} clip(s)`);
  return {
    ok: true,
    summary: `Selected ${batch.selectionClipIds.length} clip(s)`,
    data: { ok: true, clipIds: batch.selectionClipIds },
    mutated: true,
  };
}

function applyTrackFlagsOp(
  batch: MutationBatch,
  op: Record<string, unknown>,
): ToolResult {
  const trackId = typeof op.trackId === "string" ? op.trackId : "";
  if (!trackId) {
    return {
      ok: false,
      summary: "trackId is required",
      data: { error: "missing_trackId" },
    };
  }
  const idx = batch.tracks.findIndex((t) => t.id === trackId);
  if (idx < 0) {
    return {
      ok: false,
      summary: `Track not found: ${trackId}`,
      data: { error: "track_not_found", trackId },
    };
  }
  const track = { ...batch.tracks[idx]! };
  const path = typeof op.path === "string" ? op.path : "";
  if (
    path !== "locked" &&
    path !== "hidden" &&
    path !== "muted" &&
    path !== "solo"
  ) {
    return {
      ok: false,
      summary: `Unknown track path: ${path}`,
      data: { error: "unknown_path", path, hint: "track.flags" },
    };
  }
  if (typeof op.value !== "boolean") {
    return {
      ok: false,
      summary: `${path} must be boolean`,
      data: { error: "invalid_type", path },
    };
  }
  (track as Record<string, unknown>)[path] = op.value;
  const tracks = batch.tracks.slice();
  tracks[idx] = track;
  batch.tracks = tracks;
  markBatchDirty(batch, `Set track ${trackId}.${path}=${op.value}`);
  return {
    ok: true,
    summary: `Set track ${trackId}.${path}`,
    data: { ok: true, trackId, path, value: op.value },
    mutated: true,
  };
}

function applyMediaNotesOp(
  batch: MutationBatch,
  op: Record<string, unknown>,
): ToolResult {
  const path = typeof op.path === "string" ? op.path : "notes";
  if (path !== "notes") {
    return {
      ok: false,
      summary: `Unknown media path: ${path}. Use path notes.`,
      data: { error: "unknown_path", path, hint: "media.notes" },
    };
  }
  const id =
    (typeof op.mediaId === "string" ? op.mediaId.trim() : "") ||
    getEditorStore().selectedMediaId ||
    "";
  if (!id) {
    return {
      ok: false,
      summary: "mediaId is required for target=media",
      data: { error: "missing_mediaId" },
    };
  }
  const value = op.op === "unset" ? "" : op.value;
  const written = writeMediaNotes(id, value);
  if (!written.ok) {
    return {
      ok: false,
      summary:
        written.error === "unknown_media"
          ? `Unknown media: ${id}`
          : "Could not write media notes",
      data: { error: written.error, mediaId: id },
    };
  }
  markBatchDirty(
    batch,
    written.item.hasNotes
      ? `Set notes on ${written.item.name}`
      : `Cleared notes on ${written.item.name}`,
  );
  return {
    ok: true,
    summary: written.item.hasNotes
      ? `Set notes on ${written.item.name}`
      : `Cleared notes on ${written.item.name}`,
    data: {
      ok: true,
      mediaId: written.item.id,
      notes: written.item.notes,
      hasNotes: written.item.hasNotes,
      tasks: written.item.tasks,
      openTasks: written.item.openTasks,
      doneTasks: written.item.doneTasks,
    },
    mutated: true,
  };
}

function applySetOp(
  batch: MutationBatch,
  op: Record<string, unknown>,
): ToolResult {
  const target = typeof op.target === "string" ? op.target : "";
  if (target === "project") return applyProjectOp(batch, op);
  if (target === "session") return applySessionOp(batch, op);
  if (target === "track") return applyTrackFlagsOp(batch, op);
  if (target === "media") return applyMediaNotesOp(batch, op);

  if (target !== "clip") {
    return {
      ok: false,
      summary: `Unknown target: ${target}`,
      data: { error: "unknown_target", target },
    };
  }

  const resolved = resolveClipId(op, batch.tracks);
  if ("error" in resolved) return resolved.error;
  const editable = assertEditable(batch.tracks, resolved.clipId);
  if (isToolResult(editable)) return editable;

  const path = typeof op.path === "string" ? op.path : "";
  if (!path) {
    return {
      ok: false,
      summary: "path is required",
      data: { error: "missing_path" },
    };
  }

  const next =
    op.op === "unset"
      ? unsetClipPath(editable.clip, path)
      : setClipPath(editable.clip, path, op.value);
  if (isToolResult(next)) return next;

  return applyToBatch(
    batch,
    resolved.clipId,
    next,
    `${op.op === "unset" ? "Unset" : "Set"} ${path} on ${resolved.clipId}`,
  );
}

export async function executeDocumentPatchAsync(
  input: Record<string, unknown>,
  batch: MutationBatch,
): Promise<ToolResult> {
  const ops = await resolveOpsInputAsync(input);
  if (!Array.isArray(ops)) return ops;
  return executeDocumentPatch({ ops }, batch);
}

export function executeDocumentPatch(
  input: Record<string, unknown>,
  batch: MutationBatch,
): ToolResult {
  const ops = resolveOpsInput(input);
  if (!Array.isArray(ops)) return ops;

  const results: Array<Record<string, unknown>> = [];
  let anyMutated = false;

  for (const raw of ops) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return {
        ok: false,
        summary: "Each op must be an object",
        data: { error: "invalid_op", results },
      };
    }
    const op = raw as Record<string, unknown>;
    const kind = typeof op.op === "string" ? op.op : "";
    let result: ToolResult;
    if (kind === "set" || kind === "unset") {
      result = applySetOp(batch, op);
    } else if (
      kind === "keyframe.set" ||
      kind === "keyframe.clear" ||
      kind === "keyframe.clearAll"
    ) {
      result = applyKeyframeOp(batch, op);
    } else {
      result = {
        ok: false,
        summary: `Unknown op: ${kind}`,
        data: { error: "unknown_op", op: kind },
      };
    }
    if (!result.ok) {
      return {
        ok: false,
        summary: result.summary,
        data: { error: "op_failed", failed: result.data, results },
      };
    }
    anyMutated = anyMutated || Boolean(result.mutated);
    results.push({ ok: true, summary: result.summary, data: result.data });
  }

  // Validate capability registry knows about clip.text etc. (soft check)
  void getCapability;

  return {
    ok: true,
    summary:
      results.length === 1
        ? String(results[0]!.summary)
        : `Applied ${results.length} patch ops`,
    data: { ok: true, results },
    mutated: anyMutated,
  };
}

/** Preview trim duration for confirm gate (timeline_edit). */
export function previewTracksFromBatch(batch: MutationBatch): Track[] {
  return batch.tracks;
}
