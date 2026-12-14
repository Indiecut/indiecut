import { defaultAnimatableTransform } from "../engine/animatable";
import { snapMs, snapThresholdMs } from "../engine/snap";
import {
  addClipToTrack,
  ensureTrackForRange,
} from "../engine/timelineOps";
import type { CanvasClipParams, Clip, Track } from "../project/types";
import { getEditorStore } from "../store/editorStore";
import { canvasAssetFromParams, findCanvasAsset } from "../canvas/canvasLibrary";
import { defaultCanvasParams } from "../canvas/compileCanvasCode";
import type { CanvasAssetRef } from "../project/types";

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
  canvasAssetId?: string;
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
    canvasAssetId: opts.canvasAssetId,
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

export function registerCanvasAsset(
  asset: CanvasAssetRef,
): CanvasAssetRef {
  getEditorStore().upsertCanvasAsset(asset);
  return asset;
}

export function addCanvasAssetToTimeline(
  assetId: string,
  targetTrackId?: string,
  opts?: { startMs?: number; exactStart?: boolean },
): Clip | null {
  const store = getEditorStore();
  const asset = findCanvasAsset(store.project, assetId);
  if (!asset) return null;
  const placed = placeCanvasOnTracks({
    tracks: store.project.tracks,
    canvas: {
      ...asset.canvas,
      params: { ...asset.canvas.params },
      runtimeError: null,
    },
    canvasAssetId: asset.id,
    targetTrackId,
    startMs: opts?.startMs,
    durationMs: asset.durationMs,
    exactStart: opts?.exactStart,
    blendMode: asset.blendMode ?? "normal",
    playheadMs: store.project.playheadMs,
    magnetEnabled: store.magnetEnabled && !opts?.exactStart,
    pxPerSec: store.timelinePxPerSec,
  });
  if (!placed) return null;
  store.commitTracks(placed.tracks, `Add canvas ${asset.name}`, {
    clipId: placed.clip.id,
    trackId: placed.trackId,
  });
  return placed.clip;
}

export function addCanvasParamsToTimeline(opts: {
  canvas: CanvasClipParams;
  durationMs?: number;
  blendMode?: Clip["blendMode"];
  targetTrackId?: string;
  label?: string;
  canvasAssetId?: string;
}): Clip | null {
  const store = getEditorStore();
  const asset =
    (opts.canvasAssetId
      ? findCanvasAsset(store.project, opts.canvasAssetId)
      : undefined) ??
    registerCanvasAsset(
      canvasAssetFromParams({
        canvas: opts.canvas,
        durationMs: opts.durationMs,
        blendMode: opts.blendMode,
        id: opts.canvasAssetId,
      }),
    );
  return addCanvasAssetToTimeline(asset.id, opts.targetTrackId);
}
