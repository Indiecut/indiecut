import { defaultAnimatableTransform } from "../engine/animatable";
import { snapMs, snapThresholdMs } from "../engine/snap";
import {
  addClipToTrack,
  ensureTrackForRange,
  ensureVisualAvTrackForRange,
  isVisualAvTrack,
} from "../engine/timelineOps";
import type { Clip, MediaAssetRef, MediaKind, Track } from "../project/types";
import { AI_IMAGE_DURATION_MS } from "./placeImageOnTracks";

/** Upper bound for back-to-back copies in a single placement. */
export const MAX_PLACE_MEDIA_LOOP_COUNT = 64;

function newClipId(): string {
  return `clip_${Math.random().toString(36).slice(2, 10)}`;
}

function clipKindFor(kind: MediaKind): Clip["kind"] {
  if (kind === "audio") return "audio";
  if (kind === "image") return "image";
  return "video";
}

function trackAcceptsAsset(track: Track, kind: MediaKind): boolean {
  if (kind === "audio") return track.type === "audio";
  // video / image → video or overlay only
  return isVisualAvTrack(track.type);
}

function defaultDurationMs(asset: MediaAssetRef): number {
  if (asset.kind === "image" && !(asset.durationMs > 0)) {
    return AI_IMAGE_DURATION_MS;
  }
  return Math.max(asset.durationMs, 1000);
}

function normalizeLoopCount(loopCount: number | undefined): number {
  if (typeof loopCount !== "number" || !Number.isFinite(loopCount)) return 1;
  return Math.min(
    MAX_PLACE_MEDIA_LOOP_COUNT,
    Math.max(1, Math.floor(loopCount)),
  );
}

export type PlaceMediaOnTracksOpts = {
  tracks: Track[];
  asset: MediaAssetRef;
  targetTrackId?: string;
  startMs?: number;
  /** Per-copy duration; defaults to the asset duration (min 1s; stills 3s). */
  durationMs?: number;
  exactStart?: boolean;
  playheadMs: number;
  magnetEnabled: boolean;
  pxPerSec: number;
  /** Back-to-back copies (default 1, max 64). */
  loopCount?: number;
};

export type PlaceMediaOnTracksResult = {
  tracks: Track[];
  clips: Clip[];
  trackIds: string[];
  firstClip: Clip;
  firstTrackId: string;
};

/**
 * Pure placement of a video / image / audio media asset onto timeline tracks.
 * With `loopCount > 1`, places N back-to-back copies (each with a new id).
 * Does not commit — callers apply via MutationBatch / commitTracks.
 */
export function placeMediaOnTracks(
  opts: PlaceMediaOnTracksOpts,
): PlaceMediaOnTracksResult | null {
  const { asset } = opts;
  if (asset.kind === "model") return null;
  let tracks = opts.tracks;
  let preferredTrackId: string | undefined;

  if (opts.targetTrackId) {
    const candidate = tracks.find((t) => t.id === opts.targetTrackId);
    if (
      candidate &&
      !candidate.locked &&
      trackAcceptsAsset(candidate, asset.kind)
    ) {
      preferredTrackId = candidate.id;
    }
  }

  const durationMs = Math.max(
    1,
    Math.round(opts.durationMs ?? defaultDurationMs(asset)),
  );
  const loopCount = normalizeLoopCount(opts.loopCount);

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

  const kind = clipKindFor(asset.kind);
  const clips: Clip[] = [];
  const trackIds: string[] = [];

  for (let i = 0; i < loopCount; i++) {
    const copyStartMs = startMs + i * durationMs;

    const ensured =
      asset.kind === "audio"
        ? ensureTrackForRange(tracks, "audio", copyStartMs, durationMs, {
            preferredTrackId,
          })
        : ensureVisualAvTrackForRange(tracks, copyStartMs, durationMs, {
            preferredTrackId,
          });
    tracks = ensured.tracks;
    const track = tracks.find((t) => t.id === ensured.trackId);
    if (!track || track.locked) return null;

    const clip: Clip = {
      id: newClipId(),
      kind,
      mediaId: asset.id,
      startMs: copyStartMs,
      durationMs,
      inMs: 0,
      outMs: durationMs,
      ...(kind === "video" || kind === "image"
        ? {
            transform: defaultAnimatableTransform(),
            blendMode: "normal" as const,
          }
        : {}),
    };

    const next = addClipToTrack(tracks, track.id, clip);
    if (!next) return null;
    tracks = next;
    clips.push(clip);
    trackIds.push(track.id);
    // Keep copies on the same lane when it stays free.
    preferredTrackId = track.id;
  }

  return {
    tracks,
    clips,
    trackIds,
    firstClip: clips[0],
    firstTrackId: trackIds[0],
  };
}
