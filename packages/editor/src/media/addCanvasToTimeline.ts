import { defaultAnimatableTransform } from "../engine/animatable";
import { snapMs, snapThresholdMs } from "../engine/snap";
import {
  addClipToTrack,
  ensureTrackForRange,
} from "../engine/timelineOps";
import type { CanvasClipParams, Clip, Track } from "../project/types";
import { getEditorStore } from "../store/editorStore";
import {
  canvasPresetToClipParams,
  findCanvasPreset,
  type CanvasPreset,
} from "../canvas/canvasPresets";
import { defaultCanvasParams } from "../canvas/compileCanvasCode";

export const CANVAS_DRAG_MIME = "application/x-indiecut-canvas";
export const DEFAULT_CANVAS_DURATION_MS = 4000;

function newClipId(): string {
  return `clip_${Math.random().toString(36).slice(2, 10)}`;
}

export type PlaceCanvasOnTracksOpts = {
  tracks: Track[];
  canvas: CanvasClipParams;
  targetTrackId?: string;
  startMs?: number;
  durationMs?: number;
  exactStart?: boolean;
  blendMode?: Clip["blendMode"];
  transform?: Clip["transform"];
  playheadMs: number;
  magnetEnabled: boolean;
  pxPerSec: number;
};

export type PlaceCanvasOnTracksResult = {
  tracks: Track[];
  clip: Clip;
  trackId: string;
};

/**
 * Pure placement of a procedural canvas overlay onto a canvas track.
 */
export function placeCanvasOnTracks(
  opts: PlaceCanvasOnTracksOpts,
): PlaceCanvasOnTracksResult | null {
  let tracks = opts.tracks;
  let preferredTrackId: string | undefined;

  if (opts.targetTrackId) {
    const candidate = tracks.find((t) => t.id === opts.targetTrackId);
    if (candidate && !candidate.locked && candidate.type === "canvas") {
      preferredTrackId = candidate.id;
    }
  }

  const durationMs = Math.max(
    500,
    Math.round(opts.durationMs ?? DEFAULT_CANVAS_DURATION_MS),
  );
  let startMs =
    typeof opts.startMs === "number" && Number.isFinite(opts.startMs)
      ? opts.startMs
      : opts.playheadMs;
  if (opts.magnetEnabled && !opts.exactStart) {
    const edges: number[] = [0, opts.playheadMs];
    for (const t of tracks) {
      for (const c of t.clips) {
        edges.push(c.startMs, c.startMs + c.durationMs);
      }
    }
    startMs = snapMs(startMs, edges, snapThresholdMs(opts.pxPerSec));
  }
  startMs = Math.max(0, Math.round(startMs));

  const ensured = ensureTrackForRange(tracks, "canvas", startMs, durationMs, {
    preferredTrackId,
  });
  tracks = ensured.tracks;
  const track = tracks.find((t) => t.id === ensured.trackId);
  if (!track || track.locked) return null;

  const clip: Clip = {
    id: newClipId(),
    kind: "canvas",
    startMs,
    durationMs,
    inMs: 0,
    outMs: durationMs,
    transform: opts.transform ?? defaultAnimatableTransform(),
    blendMode: opts.blendMode ?? "normal",
    canvas: {
      ...opts.canvas,
      params: defaultCanvasParams(opts.canvas.params),
      runtimeError: opts.canvas.runtimeError ?? null,
    },
  };

  const next = addClipToTrack(tracks, track.id, clip);
  if (!next) return null;
  return { tracks: next, clip, trackId: track.id };
}

export function addCanvasPresetToTimeline(
  presetOrId: CanvasPreset | string,
  targetTrackId?: string,
): Clip | null {
  const preset =
    typeof presetOrId === "string"
      ? findCanvasPreset(presetOrId)
      : presetOrId;
  if (!preset) return null;

  const store = getEditorStore();
  const placed = placeCanvasOnTracks({
    tracks: store.project.tracks,
    canvas: canvasPresetToClipParams(preset),
    targetTrackId,
    durationMs: preset.defaultDurationMs,
    blendMode: preset.blendMode ?? "normal",
    playheadMs: store.project.playheadMs,
    magnetEnabled: store.magnetEnabled,
    pxPerSec: store.timelinePxPerSec,
  });
  if (!placed) return null;

  store.commitTracks(placed.tracks, `Add canvas ${preset.name}`, {
    clipId: placed.clip.id,
    trackId: placed.trackId,
  });
  return placed.clip;
}
