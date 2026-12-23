import {
  defaultAnimatableTransform,
  setAnimatableOnClip,
  staticAnimatable,
} from "../../engine/animatable";
import { presetPoints } from "../../geometry/vectorShape";
import {
  findClipInTracks,
  isFreelyResizableClip,
  moveClip,
  pasteClips,
  pruneEmptyTracks,
  ripplePushLaterClips,
  rippleDeleteMany,
  splitClipAt,
  trackRangeIsFree,
  trimClipEdge,
} from "../../engine/timelineOps";
import { placeStickerOnTracks } from "../../media/addStickerToTimeline";
import {
  placeTextOnTracks,
  textPropsForPreset,
  type TextPresetId,
} from "../../media/addTextToTimeline";
import { placeCanvasOnTracks } from "../../media/addCanvasToTimeline";
import { placeThreeOnTracks } from "../../media/addThreeToTimeline";
import { findThreeAsset, threeAssetFromParams } from "../../three/threeLibrary";
import { threeBlockManifest } from "../../three/threeBlocks";
import { validateThreeCode } from "../../three/compileThreeCode";
import {
  defaultThreeParams,
  normalizeThreeParams,
} from "../../three/threeProgram";
import type { ThreeClipParams } from "../../project/types";
import { placeMediaOnTracks } from "../../media/placeMediaOnTracks";
import { canvasAssetFromParams, findCanvasAsset } from "../../canvas/canvasLibrary";
import { canvasBlockManifest } from "../../canvas/canvasBlocks";
import { defaultCanvasParams } from "../../canvas/compileCanvasCode";
import { validateCanvasCode } from "../../canvas/canvasRasterClient";
import type { CanvasClipParams, Clip, TextProps, Track } from "../../project/types";
import { SHAPE_STICKER_ID } from "../../project/types";
import { findSticker, loadStickerManifest } from "../../stickers/manifest";
import { defaultShapeStickerStyle } from "../../stickers/shapeStickerSvg";
import { frameDurationMs, getEditorStore } from "../../store/editorStore";
import {
  normalizeTextProps,
  replaceContentKeepingBaseStyle,
} from "../../text/runs";
import {
  assertEditable,
  isToolResult,
  mergeText,
  resolveClipId,
} from "../tools/clipHelpers";
import { markBatchDirty, type MutationBatch } from "../tools/mutationBatch";
import type { ToolResult } from "../tools/types";
import { hasOpsInput, resolveOpsInputAsync } from "./opsInput";

export type TimelineCollisionMode = "spill" | "ripple" | "none";

export type TimelineEditOptions = {
  collision: TimelineCollisionMode;
  /** Magnet snapping (default OFF for AI edits). */
  snap: boolean;
};

/** Upper bound for insertMedia startMsList placements in one call. */
export const MAX_START_MS_LIST = 500;

const DEFAULT_EDIT_OPTIONS: TimelineEditOptions = {
  collision: "spill",
  snap: false,
};

/**
 * Shared parse of `collision` / `snap`. Values on `input` win; otherwise
 * `defaults` (e.g. batch top-level) apply.
 */
function parseEditOptions(
  input: Record<string, unknown>,
  defaults: TimelineEditOptions = DEFAULT_EDIT_OPTIONS,
): TimelineEditOptions | ToolResult {
  let collision = defaults.collision;
  if (input.collision !== undefined) {
    if (
      input.collision !== "spill" &&
      input.collision !== "ripple" &&
      input.collision !== "none"
    ) {
      return {
        ok: false,
        summary: `Invalid collision: ${String(input.collision)} (use spill | ripple | none)`,
        data: { error: "invalid_collision", collision: input.collision },
      };
    }
    collision = input.collision;
  }
  const snap = input.snap === undefined ? defaults.snap : input.snap === true;
  return { collision, snap };
}

function applyTracks(
  batch: MutationBatch,
  tracks: Track[],
  label: string,
  data: Record<string, unknown> = {},
): ToolResult {
  batch.tracks = tracks;
  markBatchDirty(batch, label);
  return {
    ok: true,
    summary: label,
    data: { ok: true, ...data },
    mutated: true,
  };
}

function mediaDurationForClip(clip: Clip): number | null {
  if (!clip.mediaId) return null;
  const entry = getEditorStore().project.mediaIndex.find(
    (m) => m.id === clip.mediaId,
  );
  return entry?.durationMs ?? null;
}

export function previewTrimDurationMs(
  tracks: Track[],
  input: Record<string, unknown>,
): { clipId: string; beforeMs: number; afterMs: number } | null {
  const resolved = resolveClipId(input, tracks);
  if ("error" in resolved) return null;
  const found = findClipInTracks(tracks, resolved.clipId);
  if (!found) return null;
  const clip = found.clip;
  const next = resolveTrimTargets(clip, input);
  if (!next) return null;
  return {
    clipId: resolved.clipId,
    beforeMs: clip.durationMs,
    afterMs: next.durationMs,
  };
}

function resolveTrimTargets(
  clip: Clip,
  input: Record<string, unknown>,
): { startMs: number; durationMs: number; inMs: number; outMs: number } | null {
  let startMs = clip.startMs;
  let durationMs = clip.durationMs;
  let inMs = clip.inMs;
  let outMs = clip.outMs;

  const hasStart =
    typeof input.startMs === "number" && Number.isFinite(input.startMs);
  const hasDur =
    typeof input.durationMs === "number" && Number.isFinite(input.durationMs);
  const hasIn = typeof input.inMs === "number" && Number.isFinite(input.inMs);
  const hasOut =
    typeof input.outMs === "number" && Number.isFinite(input.outMs);

  if (!hasStart && !hasDur && !hasIn && !hasOut) return null;

  if (hasStart) startMs = Math.max(0, input.startMs as number);
  if (hasDur) durationMs = Math.max(1, input.durationMs as number);
  if (hasIn) inMs = Math.max(0, input.inMs as number);
  if (hasOut) outMs = Math.max(inMs + 1, input.outMs as number);

  if (isFreelyResizableClip(clip.kind)) {
    if (hasIn || hasOut) {
      durationMs = Math.max(1, outMs - inMs);
    }
    inMs = 0;
    outMs = durationMs;
  } else if (hasIn || hasOut) {
    durationMs = Math.max(1, outMs - inMs);
  } else if (hasDur) {
    outMs = inMs + durationMs;
  }

  return { startMs, durationMs, inMs, outMs };
}

function executeMove(
  input: Record<string, unknown>,
  batch: MutationBatch,
  options: TimelineEditOptions = DEFAULT_EDIT_OPTIONS,
): ToolResult {
  const resolved = resolveClipId(input, batch.tracks);
  if ("error" in resolved) return resolved.error;
  const editable = assertEditable(batch.tracks, resolved.clipId);
  if (isToolResult(editable)) return editable;

  if (typeof input.startMs !== "number" || !Number.isFinite(input.startMs)) {
    return {
      ok: false,
      summary: "startMs is required",
      data: { error: "missing_startMs" },
    };
  }

  const store = getEditorStore();
  const targetTrackId =
    typeof input.trackId === "string" && input.trackId
      ? input.trackId
      : undefined;

  if (targetTrackId) {
    const dest = batch.tracks.find((t) => t.id === targetTrackId);
    if (!dest) {
      return {
        ok: false,
        summary: `Track not found: ${targetTrackId}`,
        data: { error: "track_not_found", trackId: targetTrackId },
      };
    }
    if (dest.locked || dest.hidden) {
      return {
        ok: false,
        summary: `Track is ${dest.locked ? "locked" : "hidden"} (${targetTrackId})`,
        data: {
          error: dest.locked ? "track_locked" : "track_hidden",
          trackId: targetTrackId,
        },
      };
    }
  }

  let tracksBefore = batch.tracks;

  if (options.collision === "ripple") {
    const found = findClipInTracks(tracksBefore, resolved.clipId);
    const destTrack = targetTrackId
      ? tracksBefore.find((t) => t.id === targetTrackId)
      : found?.track;
    if (found && destTrack) {
      const newStart = Math.max(0, input.startMs);
      const dur = found.clip.durationMs;
      if (!trackRangeIsFree(destTrack, newStart, dur, resolved.clipId)) {
        const newEnd = newStart + dur;
        const overlapping = destTrack.clips
          .filter(
            (c) =>
              c.id !== resolved.clipId &&
              c.startMs < newEnd &&
              newStart < c.startMs + c.durationMs,
          )
          .sort((a, b) => a.startMs - b.startMs);
        const firstOverlapping = overlapping[0];
        if (firstOverlapping) {
          tracksBefore = ripplePushLaterClips({
            tracks: tracksBefore,
            trackId: destTrack.id,
            fromMs: firstOverlapping.startMs,
            deltaMs: newEnd - firstOverlapping.startMs,
            excludeClipId: resolved.clipId,
          });
        }
      }
    }
  }

  const result = moveClip({
    tracks: tracksBefore,
    clipId: resolved.clipId,
    startMs: input.startMs,
    playheadMs: store.project.playheadMs,
    magnetEnabled: options.snap,
    pxPerSec: store.timelinePxPerSec,
    targetTrackId,
    intentionalLaneMove: Boolean(targetTrackId),
  });

  if (!result) {
    return {
      ok: false,
      summary: `Could not move clip ${resolved.clipId}`,
      data: { error: "move_failed", clipId: resolved.clipId },
    };
  }

  // none / ripple: never open a spill lane — fail without touching the batch.
  if (
    options.collision !== "spill" &&
    (result.usedSpillTrackId || result.tracks.length > tracksBefore.length)
  ) {
    return {
      ok: false,
      summary: `Move of ${resolved.clipId} to ${Math.round(input.startMs)}ms would collide and spill onto a new track (collision=${options.collision})`,
      data: {
        error: "collision_would_spill",
        clipId: resolved.clipId,
        startMs: input.startMs,
        collision: options.collision,
      },
    };
  }

  return applyTracks(
    batch,
    result.tracks,
    `Moved ${resolved.clipId} to ${Math.round(input.startMs)}ms`,
    { clipId: resolved.clipId, startMs: input.startMs, trackId: targetTrackId },
  );
}

function executeTrim(
  input: Record<string, unknown>,
  batch: MutationBatch,
): ToolResult {
  const resolved = resolveClipId(input, batch.tracks);
  if ("error" in resolved) return resolved.error;
  const editable = assertEditable(batch.tracks, resolved.clipId);
  if (isToolResult(editable)) return editable;

  const targets = resolveTrimTargets(editable.clip, input);
  if (!targets) {
    return {
      ok: false,
      summary: "Provide inMs, outMs, startMs, and/or durationMs",
      data: { error: "empty_trim" },
    };
  }

  const store = getEditorStore();
  const minDur = frameDurationMs(store.project.fps);
  const clip = editable.clip;
  let tracks = batch.tracks;

  if (isFreelyResizableClip(clip.kind)) {
    const next: Clip = {
      ...clip,
      startMs: targets.startMs,
      durationMs: targets.durationMs,
      inMs: 0,
      outMs: targets.durationMs,
    };
    const replaced = tracks.map((track) => {
      const idx = track.clips.findIndex((c) => c.id === resolved.clipId);
      if (idx < 0) return track;
      const clips = track.clips.slice();
      clips[idx] = next;
      return { ...track, clips };
    });
    return applyTracks(
      batch,
      replaced,
      `Trimmed ${resolved.clipId} to ${Math.round(targets.durationMs)}ms`,
      {
        clipId: resolved.clipId,
        startMs: targets.startMs,
        durationMs: targets.durationMs,
      },
    );
  }

  const mediaDur = mediaDurationForClip(clip);
  const endMs = targets.startMs + targets.durationMs;

  if (targets.startMs !== clip.startMs || targets.inMs !== clip.inMs) {
    const left = trimClipEdge({
      tracks,
      clipId: resolved.clipId,
      edge: "left",
      globalMs: targets.startMs,
      playheadMs: store.project.playheadMs,
      magnetEnabled: false,
      pxPerSec: store.timelinePxPerSec,
      minDurationMs: minDur,
      mediaDurationMs: mediaDur,
    });
    if (!left) {
      return {
        ok: false,
        summary: `Could not trim left edge of ${resolved.clipId}`,
        data: { error: "trim_left_failed", clipId: resolved.clipId },
      };
    }
    tracks = left.tracks;
  }

  const afterLeft = findClipInTracks(tracks, resolved.clipId)?.clip;
  const rightTarget = endMs;

  if (
    !afterLeft ||
    afterLeft.startMs + afterLeft.durationMs !== rightTarget ||
    targets.outMs !== clip.outMs ||
    targets.durationMs !== clip.durationMs
  ) {
    const right = trimClipEdge({
      tracks,
      clipId: resolved.clipId,
      edge: "right",
      globalMs: rightTarget,
      playheadMs: store.project.playheadMs,
      magnetEnabled: false,
      pxPerSec: store.timelinePxPerSec,
      minDurationMs: minDur,
      mediaDurationMs: mediaDur,
    });
    if (!right) {
      return {
        ok: false,
        summary: `Could not trim right edge of ${resolved.clipId}`,
        data: { error: "trim_right_failed", clipId: resolved.clipId },
      };
    }
    tracks = right.tracks;
  }

  const finalClip = findClipInTracks(tracks, resolved.clipId)?.clip;
  return applyTracks(
    batch,
    tracks,
    `Trimmed ${resolved.clipId} to ${Math.round(finalClip?.durationMs ?? targets.durationMs)}ms`,
    {
      clipId: resolved.clipId,
      startMs: finalClip?.startMs ?? targets.startMs,
      durationMs: finalClip?.durationMs ?? targets.durationMs,
    },
  );
}

function executeSplit(
  input: Record<string, unknown>,
  batch: MutationBatch,
): ToolResult {
  const resolved = resolveClipId(input, batch.tracks);
  if ("error" in resolved) return resolved.error;
  const editable = assertEditable(batch.tracks, resolved.clipId);
  if (isToolResult(editable)) return editable;

  const store = getEditorStore();
  const atMs =
    typeof input.atMs === "number" && Number.isFinite(input.atMs)
      ? input.atMs
      : store.project.playheadMs;
  const minDur = frameDurationMs(store.project.fps);

  const result = splitClipAt({
    tracks: batch.tracks,
    clipId: resolved.clipId,
    globalMs: atMs,
    minDurationMs: minDur,
  });

  if (!result) {
    return {
      ok: false,
      summary: `Could not split ${resolved.clipId} at ${Math.round(atMs)}ms`,
      data: { error: "split_failed", clipId: resolved.clipId, atMs },
    };
  }

  return applyTracks(
    batch,
    result.tracks,
    `Split ${resolved.clipId} at ${Math.round(atMs)}ms`,
    {
      clipId: resolved.clipId,
      atMs,
      rightClipId: result.rightClipId,
    },
  );
}

function executeDelete(
  input: Record<string, unknown>,
  batch: MutationBatch,
): ToolResult {
  let clipIds: string[] = [];
  if (Array.isArray(input.clipIds)) {
    clipIds = input.clipIds.filter(
      (id): id is string => typeof id === "string" && !!id,
    );
  } else if (typeof input.clipId === "string" && input.clipId) {
    clipIds = [input.clipId];
  } else {
    const resolved = resolveClipId({}, batch.tracks);
    if ("error" in resolved) return resolved.error;
    clipIds = [resolved.clipId];
  }

  if (clipIds.length === 0) {
    return {
      ok: false,
      summary: "No clipIds provided",
      data: { error: "empty_clipIds" },
    };
  }

  for (const id of clipIds) {
    const editable = assertEditable(batch.tracks, id);
    if (isToolResult(editable)) return editable;
  }

  const next = rippleDeleteMany({
    tracks: batch.tracks,
    clipIds,
    mainTrackMagnetEnabled: getEditorStore().magnetEnabled,
  });

  if (!next) {
    return {
      ok: false,
      summary: `Could not delete ${clipIds.length} clip(s)`,
      data: { error: "delete_failed", clipIds },
    };
  }

  return applyTracks(
    batch,
    next,
    clipIds.length === 1
      ? `Deleted ${clipIds[0]}`
      : `Deleted ${clipIds.length} clips`,
    { clipIds },
  );
}

const INSERT_TEXT_STYLE_KEYS = [
  "content",
  "runs",
  "fontSize",
  "fontFamily",
  "color",
  "fontWeight",
  "align",
  "fontStyle",
  "letterSpacing",
  "lineHeight",
  "textTransform",
  "textDecoration",
  "gradient",
  "strokeColor",
  "strokeWidth",
  "shadowColor",
  "shadowBlur",
  "shadowOffsetX",
  "shadowOffsetY",
  "retro3DColor",
] as const;

function parseTextProps(input: Record<string, unknown>): TextProps | ToolResult {
  const preset =
    input.preset === "body" || input.preset === "title"
      ? (input.preset as TextPresetId)
      : "title";
  const base = textPropsForPreset(preset);
  const patch: Record<string, unknown> = {};
  for (const key of INSERT_TEXT_STYLE_KEYS) {
    if (input[key] !== undefined) patch[key] = input[key];
  }

  // Runs alone: seed content from runs before merge so presets don't leave "Text".
  if (patch.runs !== undefined && patch.content === undefined) {
    if (Array.isArray(patch.runs)) {
      const joined = (patch.runs as Array<{ text?: unknown }>)
        .map((r) => (typeof r?.text === "string" ? r.text : ""))
        .join("");
      if (joined) patch.content = joined;
    }
  }

  const merged = mergeText(base, patch);
  if (isToolResult(merged)) return merged;

  if (!merged.content) {
    return {
      ok: false,
      summary: "content or runs required for insertText",
      data: { error: "missing_content" },
    };
  }
  // Prefer explicit runs when provided; otherwise keep uniform base style on new content.
  if (patch.runs === undefined && typeof patch.content === "string") {
    return replaceContentKeepingBaseStyle(merged, merged.content);
  }
  return normalizeTextProps(merged);
}

function executeInsertText(
  input: Record<string, unknown>,
  batch: MutationBatch,
): ToolResult {
  const text = parseTextProps(input);
  if (isToolResult(text)) return text;

  const store = getEditorStore();
  const exactStart =
    typeof input.startMs === "number" && Number.isFinite(input.startMs);

  let transform = defaultAnimatableTransform();
  if (
    input.transform &&
    typeof input.transform === "object" &&
    !Array.isArray(input.transform)
  ) {
    const t = input.transform as Record<string, unknown>;
    transform = defaultAnimatableTransform({
      x: typeof t.x === "number" ? t.x : 0,
      y: typeof t.y === "number" ? t.y : 0,
      scaleX: typeof t.scaleX === "number" ? t.scaleX : 1,
      scaleY: typeof t.scaleY === "number" ? t.scaleY : 1,
      rotation: typeof t.rotation === "number" ? t.rotation : 0,
    });
  }

  const placed = placeTextOnTracks({
    tracks: batch.tracks,
    text,
    transform,
    targetTrackId:
      typeof input.trackId === "string" ? input.trackId : undefined,
    startMs: exactStart ? (input.startMs as number) : undefined,
    durationMs:
      typeof input.durationMs === "number" ? input.durationMs : undefined,
    exactStart,
    playheadMs: store.project.playheadMs,
    magnetEnabled: store.magnetEnabled,
    pxPerSec: store.timelinePxPerSec,
  });

  if (!placed) {
    return {
      ok: false,
      summary: "Could not insert text clip (track locked?)",
      data: { error: "insert_text_failed" },
    };
  }

  return applyTracks(
    batch,
    placed.tracks,
    `Inserted text “${text.content.slice(0, 24)}${text.content.length > 24 ? "…" : ""}”`,
    { clipId: placed.clip.id, trackId: placed.trackId },
  );
}

async function executeInsertSticker(
  input: Record<string, unknown>,
  batch: MutationBatch,
): Promise<ToolResult> {
  const stickerId =
    typeof input.stickerId === "string" ? input.stickerId : "";
  if (!stickerId) {
    return {
      ok: false,
      summary: "stickerId is required",
      data: { error: "missing_stickerId" },
    };
  }

  const isShapeId =
    stickerId === SHAPE_STICKER_ID ||
    stickerId.startsWith(`${SHAPE_STICKER_ID}:`);
  if (!isShapeId) {
    return {
      ok: false,
      summary:
        "Bundled kinetic stickers are editor-only. Generate a sticker with skill_run image.generate (asSticker:true). Pack stickers land in media via image.generateStickerPack; place them with insertMedia.",
      data: {
        error: "kinetic_stickers_not_available_to_agents",
        stickerId,
      },
    };
  }

  const manifest = await loadStickerManifest();
  const entry = findSticker(manifest, stickerId);
  if (!entry) {
    return {
      ok: false,
      summary: `Unknown sticker: ${stickerId}`,
      data: { error: "unknown_sticker", stickerId },
    };
  }

  const store = getEditorStore();
  const exactStart =
    typeof input.startMs === "number" && Number.isFinite(input.startMs);

  let transform: Clip["transform"] | undefined;
  if (
    input.transform &&
    typeof input.transform === "object" &&
    !Array.isArray(input.transform)
  ) {
    const t = input.transform as Record<string, unknown>;
    transform = defaultAnimatableTransform({
      x: typeof t.x === "number" ? t.x : 0,
      y: typeof t.y === "number" ? t.y : 0,
      scaleX: typeof t.scaleX === "number" ? t.scaleX : 1,
      scaleY: typeof t.scaleY === "number" ? t.scaleY : 1,
      rotation: typeof t.rotation === "number" ? t.rotation : 0,
    });
  }

  let stickerStyle: Clip["stickerStyle"] | undefined;
  const isShape =
    stickerId === SHAPE_STICKER_ID || stickerId.startsWith(`${SHAPE_STICKER_ID}:`);
  if (isShape) {
    const preset = stickerId.includes(":")
      ? stickerId.slice(SHAPE_STICKER_ID.length + 1)
      : "star";
    stickerStyle =
      preset === "custom"
        ? {
            ...defaultShapeStickerStyle("star"),
            shapePreset: "custom",
          }
        : defaultShapeStickerStyle(
            preset as Parameters<typeof defaultShapeStickerStyle>[0],
          );
    if (
      input.stickerStyle &&
      typeof input.stickerStyle === "object" &&
      !Array.isArray(input.stickerStyle)
    ) {
      stickerStyle = {
        ...stickerStyle,
        ...(input.stickerStyle as Clip["stickerStyle"]),
      };
    }
    if (stickerStyle?.shapePreset === "custom" && !stickerStyle.points) {
      stickerStyle.points = presetPoints("star");
    }
  } else if (
    input.stickerStyle &&
    typeof input.stickerStyle === "object" &&
    !Array.isArray(input.stickerStyle)
  ) {
    stickerStyle = input.stickerStyle as Clip["stickerStyle"];
  }

  const placed = placeStickerOnTracks({
    tracks: batch.tracks,
    entry: isShape ? { ...entry, id: SHAPE_STICKER_ID } : entry,
    targetTrackId:
      typeof input.trackId === "string" ? input.trackId : undefined,
    startMs: exactStart ? (input.startMs as number) : undefined,
    durationMs:
      typeof input.durationMs === "number" ? input.durationMs : undefined,
    exactStart,
    transform,
    stickerStyle,
    playheadMs: store.project.playheadMs,
    magnetEnabled: store.magnetEnabled,
    pxPerSec: store.timelinePxPerSec,
  });

  if (!placed) {
    return {
      ok: false,
      summary: "Could not insert sticker (track locked?)",
      data: { error: "insert_sticker_failed", stickerId },
    };
  }

  return applyTracks(
    batch,
    placed.tracks,
    `Inserted sticker ${entry.name}`,
    { clipId: placed.clip.id, trackId: placed.trackId, stickerId },
  );
}

function executeInsertMedia(
  input: Record<string, unknown>,
  batch: MutationBatch,
  options: TimelineEditOptions = DEFAULT_EDIT_OPTIONS,
): ToolResult {
  const mediaId = typeof input.mediaId === "string" ? input.mediaId : "";
  if (!mediaId) {
    return {
      ok: false,
      summary: "mediaId is required",
      data: { error: "missing_mediaId" },
    };
  }
  const store = getEditorStore();
  const asset = store.project.mediaIndex.find((m) => m.id === mediaId);
  if (!asset) {
    return {
      ok: false,
      summary: `Media not found: ${mediaId}`,
      data: { error: "media_not_found", mediaId },
    };
  }
  if (
    asset.kind !== "image" &&
    asset.kind !== "video" &&
    asset.kind !== "audio"
  ) {
    return {
      ok: false,
      summary: `insertMedia supports audio/video/image (got ${asset.kind})`,
      data: { error: "unsupported_media_kind", kind: asset.kind },
    };
  }

  let loopCount: number | undefined;
  if (input.loopCount !== undefined) {
    if (
      typeof input.loopCount !== "number" ||
      !Number.isFinite(input.loopCount) ||
      input.loopCount < 1
    ) {
      return {
        ok: false,
        summary: "loopCount must be an integer >= 1",
        data: { error: "invalid_loopCount", loopCount: input.loopCount },
      };
    }
    loopCount = Math.floor(input.loopCount);
  }

  let volumeDb: number | undefined;
  if (input.volumeDb !== undefined) {
    if (typeof input.volumeDb !== "number" || !Number.isFinite(input.volumeDb)) {
      return {
        ok: false,
        summary: "volumeDb must be a finite number (dB, 0 = unity)",
        data: { error: "invalid_volumeDb", volumeDb: input.volumeDb },
      };
    }
    if (asset.kind === "image") {
      return {
        ok: false,
        summary: "volumeDb is not supported for image media",
        data: { error: "volume_not_supported", kind: asset.kind },
      };
    }
    volumeDb = input.volumeDb;
  }

  let startMsList: number[] | undefined;
  if (input.startMsList !== undefined) {
    if (loopCount !== undefined || input.startMs !== undefined) {
      return {
        ok: false,
        summary: "startMsList cannot be combined with startMs or loopCount",
        data: { error: "invalid_args" },
      };
    }
    if (
      !Array.isArray(input.startMsList) ||
      input.startMsList.length === 0 ||
      input.startMsList.length > MAX_START_MS_LIST ||
      !input.startMsList.every(
        (t) => typeof t === "number" && Number.isFinite(t),
      )
    ) {
      return {
        ok: false,
        summary: `startMsList must be 1-${MAX_START_MS_LIST} finite numbers (ms)`,
        data: { error: "invalid_startMsList" },
      };
    }
    startMsList = input.startMsList as number[];
  }

  const targetTrackId =
    typeof input.trackId === "string" ? input.trackId : undefined;
  const durationMs =
    typeof input.durationMs === "number" ? input.durationMs : undefined;
  const placeAt = (
    tracks: Track[],
    startMs: number | undefined,
    copies: number | undefined,
  ) =>
    placeMediaOnTracks({
      tracks,
      asset,
      targetTrackId,
      startMs,
      durationMs,
      exactStart: startMs !== undefined,
      playheadMs: store.project.playheadMs,
      magnetEnabled: options.snap,
      pxPerSec: store.timelinePxPerSec,
      loopCount: copies,
    });

  let tracks = batch.tracks;
  const clips: Clip[] = [];
  const trackIds: string[] = [];
  const starts: Array<number | undefined> = startMsList ?? [
    typeof input.startMs === "number" && Number.isFinite(input.startMs)
      ? input.startMs
      : undefined,
  ];
  for (const startMs of starts) {
    const placed = placeAt(tracks, startMs, loopCount);
    if (!placed) {
      return {
        ok: false,
        summary: "Could not place media (track locked?)",
        data: {
          error: "insert_media_failed",
          mediaId,
          ...(startMs !== undefined ? { startMs } : {}),
        },
      };
    }
    tracks = placed.tracks;
    clips.push(...placed.clips);
    trackIds.push(...placed.trackIds);
  }

  if (volumeDb !== undefined) {
    const newIds = new Set(clips.map((c) => c.id));
    const volume = staticAnimatable(volumeDb);
    tracks = tracks.map((t) =>
      t.clips.some((c) => newIds.has(c.id))
        ? {
            ...t,
            clips: t.clips.map((c) =>
              newIds.has(c.id)
                ? { ...c, ...setAnimatableOnClip(c, "audio.volumeDb", volume) }
                : c,
            ),
          }
        : t,
    );
  }

  const multiple = clips.length > 1;
  const volumeLabel = volumeDb !== undefined ? ` at ${volumeDb} dB` : "";
  return applyTracks(
    batch,
    tracks,
    multiple
      ? `Placed media ${asset.name} ×${clips.length}${volumeLabel}`
      : `Placed media ${asset.name}${volumeLabel}`,
    multiple
      ? {
          mediaId,
          count: clips.length,
          firstClipId: clips[0]!.id,
          lastClipId: clips[clips.length - 1]!.id,
          trackIds: [...new Set(trackIds)],
          ...(input.returnClipIds === true
            ? { clipIds: clips.map((c) => c.id) }
            : {}),
        }
      : { clipId: clips[0]!.id, trackId: trackIds[0], mediaId },
  );
}

async function executeInsertCanvas(
  input: Record<string, unknown>,
  batch: MutationBatch,
  options: TimelineEditOptions = DEFAULT_EDIT_OPTIONS,
): Promise<ToolResult> {
  const store = getEditorStore();
  const canvasAssetId =
    typeof input.canvasAssetId === "string" ? input.canvasAssetId.trim() : "";
  let canvas: CanvasClipParams | null = null;
  let blendMode: Clip["blendMode"] = "normal";
  let libraryId: string | undefined;

  if (typeof input.presetId === "string" && input.presetId.trim()) {
    return {
      ok: false,
      summary:
        "Canvas presets are not available. Use skill_run canvas.generate, or insertCanvas with code / canvasAssetId.",
      data: { error: "canvas_presets_not_available", presetId: input.presetId },
    };
  }

  if (canvasAssetId) {
    const asset = findCanvasAsset(store.project, canvasAssetId);
    if (!asset) {
      return {
        ok: false,
        summary: `Unknown canvas asset: ${canvasAssetId}`,
        data: { error: "unknown_canvas_asset", canvasAssetId },
      };
    }
    canvas = {
      ...asset.canvas,
      params: { ...asset.canvas.params },
      runtimeError: null,
    };
    blendMode = asset.blendMode ?? "normal";
    libraryId = asset.id;
  } else if (typeof input.code === "string" && input.code.trim()) {
    const params = defaultCanvasParams(
      input.params && typeof input.params === "object"
        ? (input.params as Partial<CanvasClipParams["params"]>)
        : undefined,
    );
    const validated = await validateCanvasCode(input.code, params);
    if (!validated.ok) {
      return {
        ok: false,
        summary: `Invalid canvas code: ${validated.error}`,
        data: { error: "invalid_canvas_code", message: validated.error },
      };
    }
    canvas = {
      name: typeof input.name === "string" ? input.name : "Canvas Overlay",
      category:
        typeof input.category === "string" ? input.category : "VFX",
      code: input.code.trim(),
      params,
      runtimeError: null,
    };
    if (typeof input.blendMode === "string") {
      blendMode = input.blendMode as Clip["blendMode"];
    }
  } else {
    return {
      ok: false,
      summary: "insertCanvas requires code or canvasAssetId",
      data: { error: "missing_canvas_source" },
    };
  }

  if (!canvas) {
    return {
      ok: false,
      summary: "insertCanvas requires code or canvasAssetId",
      data: { error: "missing_canvas_source" },
    };
  }

  if (!libraryId) {
    const asset = canvasAssetFromParams({
      canvas,
      durationMs:
        typeof input.durationMs === "number" ? input.durationMs : undefined,
      blendMode,
    });
    store.upsertCanvasAsset(asset);
    libraryId = asset.id;
  }

  const exactStart =
    typeof input.startMs === "number" && Number.isFinite(input.startMs);
  const placed = placeCanvasOnTracks({
    tracks: batch.tracks,
    canvas,
    blendMode,
    canvasAssetId: libraryId,
    targetTrackId:
      typeof input.trackId === "string" ? input.trackId : undefined,
    startMs: exactStart ? (input.startMs as number) : undefined,
    durationMs:
      typeof input.durationMs === "number" ? input.durationMs : undefined,
    exactStart,
    playheadMs: store.project.playheadMs,
    magnetEnabled: options.snap,
    pxPerSec: store.timelinePxPerSec,
  });
  if (!placed) {
    return {
      ok: false,
      summary: "Could not place canvas overlay",
      data: { error: "insert_canvas_failed" },
    };
  }
  return applyTracks(
    batch,
    placed.tracks,
    `Inserted canvas ${canvas.name ?? "overlay"}`,
    {
      clipId: placed.clip.id,
      trackId: placed.trackId,
      canvasAssetId: libraryId,
      canvas: canvasBlockManifest(canvas.code),
    },
  );
}

async function executeInsertThree(
  input: Record<string, unknown>,
  batch: MutationBatch,
  options: TimelineEditOptions = DEFAULT_EDIT_OPTIONS,
): Promise<ToolResult> {
  if (
    input.scene != null ||
    (typeof input.sceneFile === "string" && input.sceneFile.trim()) ||
    input.overrides != null ||
    (typeof input.presetId === "string" && input.presetId.trim())
  ) {
    return {
      ok: false,
      summary:
        "insertThree no longer accepts scene JSON, sceneFile, overrides, or presetId. Pass code or threeAssetId.",
      data: { error: "legacy_three_json" },
    };
  }

  const store = getEditorStore();
  const threeAssetId =
    typeof input.threeAssetId === "string" ? input.threeAssetId.trim() : "";
  let three: ThreeClipParams | null = null;
  let libraryId: string | undefined;
  const blendMode: Clip["blendMode"] = "normal";

  if (threeAssetId) {
    const asset = findThreeAsset(store.project, threeAssetId);
    if (!asset) {
      return {
        ok: false,
        summary: `Unknown three asset: ${threeAssetId}`,
        data: { error: "unknown_three_asset", threeAssetId },
      };
    }
    three = normalizeThreeParams(asset.three);
    libraryId = asset.id;
  } else if (typeof input.code === "string" && input.code.trim()) {
    const params = defaultThreeParams(
      input.params && typeof input.params === "object"
        ? (input.params as Partial<ThreeClipParams["params"]>)
        : typeof input.background === "string"
          ? {
              background:
                input.background === "studio" ? "studio" : "transparent",
            }
          : undefined,
    );
    const validated = await validateThreeCode(input.code, params);
    if (!validated.ok) {
      return {
        ok: false,
        summary: `Invalid Three.js code: ${validated.error}`,
        data: { error: "invalid_three_code", message: validated.error },
      };
    }
    three = normalizeThreeParams({
      name: typeof input.name === "string" ? input.name.trim() : undefined,
      code: input.code,
      params,
      runtimeError: null,
    });
  } else {
    return {
      ok: false,
      summary: "insertThree requires code or threeAssetId",
      data: { error: "insert_three_missing_code" },
    };
  }

  if (!three) {
    return {
      ok: false,
      summary: "insertThree requires code or threeAssetId",
      data: { error: "insert_three_missing_code" },
    };
  }

  if (typeof input.background === "string") {
    three = {
      ...three,
      params: {
        ...three.params,
        background: input.background === "studio" ? "studio" : "transparent",
      },
    };
  }
  if (typeof input.name === "string" && input.name.trim()) {
    three = { ...three, name: input.name.trim() };
  }

  if (!libraryId) {
    const asset = threeAssetFromParams({
      three,
      durationMs:
        typeof input.durationMs === "number" ? input.durationMs : undefined,
      blendMode,
    });
    store.upsertThreeAsset(asset);
    libraryId = asset.id;
  }

  const exactStart =
    typeof input.startMs === "number" && Number.isFinite(input.startMs);
  const placed = placeThreeOnTracks({
    tracks: batch.tracks,
    three,
    blendMode,
    threeAssetId: libraryId,
    targetTrackId:
      typeof input.trackId === "string" ? input.trackId : undefined,
    startMs: exactStart ? (input.startMs as number) : undefined,
    durationMs:
      typeof input.durationMs === "number" ? input.durationMs : undefined,
    exactStart,
    playheadMs: store.project.playheadMs,
    magnetEnabled: options.snap,
    pxPerSec: store.timelinePxPerSec,
  });
  if (!placed) {
    return {
      ok: false,
      summary: "Could not place Three.js program",
      data: { error: "insert_three_failed" },
    };
  }
  return applyTracks(
    batch,
    placed.tracks,
    `Inserted three ${three.name ?? "program"}`,
    {
      clipId: placed.clip.id,
      trackId: placed.trackId,
      threeAssetId: libraryId,
      three: threeBlockManifest(three.code),
    },
  );
}

function executeDuplicateClip(
  input: Record<string, unknown>,
  batch: MutationBatch,
): ToolResult {
  const resolved = resolveClipId(input, batch.tracks);
  if ("error" in resolved) return resolved.error;
  const editable = assertEditable(batch.tracks, resolved.clipId);
  if (isToolResult(editable)) return editable;

  const found = findClipInTracks(batch.tracks, resolved.clipId);
  if (!found) {
    return {
      ok: false,
      summary: `Clip not found: ${resolved.clipId}`,
      data: { error: "clip_not_found", clipId: resolved.clipId },
    };
  }

  const store = getEditorStore();
  const atMs =
    typeof input.startMs === "number" && Number.isFinite(input.startMs)
      ? Math.max(0, input.startMs)
      : store.project.playheadMs;

  const pasted = pasteClips({
    tracks: batch.tracks,
    clips: [found.clip],
    sourceTrackIds: [found.track.id],
    playheadMs: atMs,
  });
  if (!pasted || !pasted.firstClipId) {
    return {
      ok: false,
      summary: `Could not duplicate ${resolved.clipId}`,
      data: { error: "duplicate_failed", clipId: resolved.clipId },
    };
  }

  const newTrackId = findClipInTracks(pasted.tracks, pasted.firstClipId)?.track
    .id;
  return applyTracks(
    batch,
    pasted.tracks,
    `Duplicated ${resolved.clipId} at ${Math.round(atMs)}ms`,
    {
      clipId: pasted.firstClipId,
      sourceClipId: resolved.clipId,
      trackId: newTrackId,
      startMs: atMs,
    },
  );
}

function executeDeleteTrack(
  input: Record<string, unknown>,
  batch: MutationBatch,
): ToolResult {
  const trackId = typeof input.trackId === "string" ? input.trackId : "";
  if (!trackId) {
    return {
      ok: false,
      summary: "trackId is required for deleteTrack",
      data: { error: "missing_trackId" },
    };
  }
  const track = batch.tracks.find((t) => t.id === trackId);
  if (!track) {
    return {
      ok: false,
      summary: `Track not found: ${trackId}`,
      data: { error: "track_not_found", trackId },
    };
  }
  if (track.locked) {
    return {
      ok: false,
      summary: `Track is locked (${trackId})`,
      data: { error: "track_locked", trackId },
    };
  }

  const clipCount = track.clips.length;
  if (clipCount > 0 && input.force !== true) {
    return {
      ok: false,
      summary: `Track ${trackId} has ${clipCount} clip(s); pass force:true to delete it with its clips`,
      data: { error: "track_not_empty", trackId, clipCount },
    };
  }

  // Remove clips first (clearing dangling links on partners), then the lane.
  const removedIds = new Set(track.clips.map((c) => c.id));
  let tracks = batch.tracks.map((t) => {
    if (t.id === trackId) return { ...t, clips: [] as Clip[] };
    if (!t.clips.some((c) => c.linkedClipId && removedIds.has(c.linkedClipId))) {
      return t;
    }
    return {
      ...t,
      clips: t.clips.map((c) =>
        c.linkedClipId && removedIds.has(c.linkedClipId)
          ? { ...c, linkedClipId: undefined }
          : c,
      ),
    };
  });
  // Filter by id (don't let prune's "keep one empty lane" rule resurrect it).
  tracks = tracks.filter((t) => t.id !== trackId);
  tracks = pruneEmptyTracks(tracks);

  return applyTracks(
    batch,
    tracks,
    clipCount > 0
      ? `Deleted track ${trackId} and ${clipCount} clip(s)`
      : `Deleted track ${trackId}`,
    { trackId, deletedClipCount: clipCount },
  );
}

function executeTrackStructure(
  input: Record<string, unknown>,
  batch: MutationBatch,
): ToolResult {
  const action = input.action;
  if (action === "add") {
    const type =
      typeof input.trackType === "string" ? input.trackType : "video";
    const id =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? `track_${crypto.randomUUID().slice(0, 8)}`
        : `track_${Date.now().toString(36)}`;
    const track: Track = {
      id,
      type: type as Track["type"],
      locked: false,
      hidden: false,
      clips: [],
    };
    const index =
      typeof input.index === "number"
        ? Math.max(0, Math.min(batch.tracks.length, input.index))
        : batch.tracks.length;
    const tracks = batch.tracks.slice();
    tracks.splice(index, 0, track);
    return applyTracks(batch, tracks, `Added ${type} track`, {
      trackId: id,
    });
  }
  if (action === "reorder") {
    const trackId = typeof input.trackId === "string" ? input.trackId : "";
    const index = typeof input.index === "number" ? input.index : -1;
    if (!trackId || index < 0) {
      return {
        ok: false,
        summary: "trackId and index required for reorder",
        data: { error: "invalid_reorder" },
      };
    }
    const from = batch.tracks.findIndex((t) => t.id === trackId);
    if (from < 0) {
      return {
        ok: false,
        summary: `Track not found: ${trackId}`,
        data: { error: "track_not_found", trackId },
      };
    }
    const tracks = batch.tracks.slice();
    const [item] = tracks.splice(from, 1);
    tracks.splice(Math.min(index, tracks.length), 0, item!);
    return applyTracks(batch, tracks, `Reordered track ${trackId}`, {
      trackId,
      index,
    });
  }
  return {
    ok: false,
    summary: `Unknown track structure action: ${String(action)}`,
    data: { error: "unknown_action", action },
  };
}

async function executeSingleTimelineAction(
  input: Record<string, unknown>,
  batch: MutationBatch,
  defaults: TimelineEditOptions,
): Promise<ToolResult> {
  const options = parseEditOptions(input, defaults);
  if (isToolResult(options)) return options;

  const action = typeof input.action === "string" ? input.action : "";
  switch (action) {
    case "move":
      return executeMove(input, batch, options);
    case "trim":
      return executeTrim(input, batch);
    case "split":
      return executeSplit(input, batch);
    case "delete":
      return executeDelete(input, batch);
    case "duplicateClip":
      return executeDuplicateClip(input, batch);
    case "insertText":
      return executeInsertText(input, batch);
    case "insertSticker":
      return executeInsertSticker(input, batch);
    case "insertMedia":
      return executeInsertMedia(input, batch, options);
    case "insertCanvas":
      return executeInsertCanvas(input, batch, options);
    case "insertThree":
      return executeInsertThree(input, batch, options);
    case "addTrack":
      return executeTrackStructure({ ...input, action: "add" }, batch);
    case "reorderTrack":
      return executeTrackStructure({ ...input, action: "reorder" }, batch);
    case "deleteTrack":
      return executeDeleteTrack(input, batch);
    default:
      return {
        ok: false,
        summary: `Unknown timeline action: ${action}. Call capability_describe on timeline.*`,
        data: { error: "unknown_action", action, hint: "timeline.move" },
      };
  }
}

/**
 * Accepts either a legacy single `{ action, ... }` or a batch
 * `{ ops: [{ action, ... }, ...], collision?, snap? }`. Top-level collision/snap
 * are the defaults for every op (an op may override). Ops run sequentially on
 * the same batch; on the first failure the batch is rolled back to its state
 * before this call (callers commit dirty batches even when ok=false) and that
 * failure is returned.
 */
export async function executeTimelineEdit(
  input: Record<string, unknown>,
  batch: MutationBatch,
): Promise<ToolResult> {
  if (!hasOpsInput(input)) {
    return executeSingleTimelineAction(input, batch, DEFAULT_EDIT_OPTIONS);
  }

  const ops = await resolveOpsInputAsync(input);
  if (!Array.isArray(ops)) return ops;
  const defaults = parseEditOptions(input);
  if (isToolResult(defaults)) return defaults;

  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    if (!op || typeof op !== "object" || Array.isArray(op)) {
      return {
        ok: false,
        summary: `ops[${i}] must be an object with an action`,
        data: { error: "invalid_ops", index: i },
      };
    }
  }

  const snapshot = {
    tracks: batch.tracks,
    labelCount: batch.labels.length,
    dirty: batch.dirty,
  };
  const results: Array<{ index: number; action: string; summary: string; data: unknown }> = [];

  for (let i = 0; i < ops.length; i++) {
    const op = ops[i] as Record<string, unknown>;
    const result = await executeSingleTimelineAction(op, batch, defaults);
    if (!result.ok) {
      batch.tracks = snapshot.tracks;
      batch.labels.length = snapshot.labelCount;
      batch.dirty = snapshot.dirty;
      const baseData =
        result.data && typeof result.data === "object" && !Array.isArray(result.data)
          ? (result.data as Record<string, unknown>)
          : { detail: result.data };
      return {
        ...result,
        summary: `ops[${i}] (${String(op.action)}) failed: ${result.summary}`,
        data: {
          ...baseData,
          failedOpIndex: i,
          rolledBack: true,
        },
        mutated: false,
      };
    }
    results.push({
      index: i,
      action: String(op.action),
      summary: result.summary,
      data: result.data,
    });
  }

  return {
    ok: true,
    summary: `Applied ${ops.length} timeline op(s)`,
    data: { ok: true, results },
    mutated: true,
  };
}
