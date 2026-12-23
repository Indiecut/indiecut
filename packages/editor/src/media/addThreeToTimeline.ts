import { defaultAnimatableTransform } from "../engine/animatable";
import {
  addClipToTrack,
  ensureTrackForRange,
} from "../engine/timelineOps";
import { snapMs, snapThresholdMs } from "../engine/snap";
import type { Clip, ThreeClipParams, Track } from "../project/types";
import { getEditorStore } from "../store/editorStore";
import {
  findThreeAsset,
  threeAssetFromParams,
} from "../three/threeLibrary";
import {
  DEFAULT_THREE_DURATION_MS,
  normalizeThreeParams,
  starterThreeParams,
} from "../three/threeProgram";
import type { ThreeAssetRef } from "../project/types";

export const THREE_DRAG_MIME = "application/x-indiecut-three";

function newClipId(): string {
  return `clip_${Math.random().toString(36).slice(2, 10)}`;
}

export type PlaceThreeOnTracksOpts = {
  tracks: Track[];
  three: ThreeClipParams;
  targetTrackId?: string;
  startMs?: number;
  durationMs?: number;
  exactStart?: boolean;
  blendMode?: Clip["blendMode"];
  transform?: Clip["transform"];
  threeAssetId?: string;
  playheadMs: number;
  magnetEnabled: boolean;
  pxPerSec: number;
};

export type PlaceThreeOnTracksResult = {
  tracks: Track[];
  clip: Clip;
  trackId: string;
};

export function placeThreeOnTracks(
  opts: PlaceThreeOnTracksOpts,
): PlaceThreeOnTracksResult | null {
  let tracks = opts.tracks;
  let preferredTrackId: string | undefined;

  if (opts.targetTrackId) {
    const candidate = tracks.find((t) => t.id === opts.targetTrackId);
    if (candidate && !candidate.locked && candidate.type === "three") {
      preferredTrackId = candidate.id;
    }
  }

  const durationMs = Math.max(
    500,
    Math.round(opts.durationMs ?? DEFAULT_THREE_DURATION_MS),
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

  const ensured = ensureTrackForRange(tracks, "three", startMs, durationMs, {
    preferredTrackId,
  });
  tracks = ensured.tracks;
  const track = tracks.find((t) => t.id === ensured.trackId);
  if (!track || track.locked) return null;

  const three = normalizeThreeParams(opts.three);
  const clip: Clip = {
    id: newClipId(),
    kind: "three",
    startMs,
    durationMs,
    inMs: 0,
    outMs: durationMs,
    transform: opts.transform ?? defaultAnimatableTransform(),
    blendMode: opts.blendMode ?? "normal",
    threeAssetId: opts.threeAssetId,
    three,
  };

  const next = addClipToTrack(tracks, track.id, clip);
  if (!next) return null;
  return { tracks: next, clip, trackId: track.id };
}

export function registerThreeAsset(asset: ThreeAssetRef): ThreeAssetRef {
  getEditorStore().upsertThreeAsset(asset);
  return asset;
}

export function addThreeAssetToTimeline(
  assetId: string,
  targetTrackId?: string,
  opts?: { startMs?: number; exactStart?: boolean },
): Clip | null {
  const store = getEditorStore();
  const asset = findThreeAsset(store.project, assetId);
  if (!asset) return null;
  const placed = placeThreeOnTracks({
    tracks: store.project.tracks,
    three: normalizeThreeParams(asset.three),
    threeAssetId: asset.id,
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
  store.commitTracks(placed.tracks, `Add three ${asset.name}`, {
    clipId: placed.clip.id,
    trackId: placed.trackId,
  });
  return placed.clip;
}

export function addThreeParamsToTimeline(opts: {
  three?: ThreeClipParams;
  durationMs?: number;
  blendMode?: Clip["blendMode"];
  targetTrackId?: string;
  threeAssetId?: string;
}): Clip | null {
  const store = getEditorStore();
  const three = normalizeThreeParams(opts.three ?? starterThreeParams());
  const asset =
    (opts.threeAssetId
      ? findThreeAsset(store.project, opts.threeAssetId)
      : undefined) ??
    registerThreeAsset(
      threeAssetFromParams({
        three,
        durationMs: opts.durationMs,
        blendMode: opts.blendMode,
        id: opts.threeAssetId,
      }),
    );
  return addThreeAssetToTimeline(asset.id, opts.targetTrackId);
}
