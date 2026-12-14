import { defaultCanvasParams } from "./compileCanvasCode";
import type {
  BlendMode,
  CanvasAssetRef,
  CanvasClipParams,
  Clip,
  ProjectDocument,
  Track,
} from "../project/types";

function newCanvasAssetId(): string {
  return `canvas_${Math.random().toString(36).slice(2, 10)}`;
}

export function canvasAssetFromClip(
  clip: Clip,
  existingId?: string,
): CanvasAssetRef | null {
  if (clip.kind !== "canvas" || !clip.canvas?.code?.trim()) return null;
  return {
    id: existingId || clip.canvasAssetId || newCanvasAssetId(),
    name: clip.canvas.name?.trim() || "Canvas",
    category: clip.canvas.category,
    durationMs: Math.max(500, clip.durationMs || 4000),
    blendMode: clip.blendMode,
    canvas: {
      ...clip.canvas,
      params: defaultCanvasParams(clip.canvas.params),
      runtimeError: clip.canvas.runtimeError ?? null,
    },
  };
}

export function canvasAssetFromParams(opts: {
  canvas: CanvasClipParams;
  durationMs?: number;
  blendMode?: BlendMode;
  id?: string;
}): CanvasAssetRef {
  return {
    id: opts.id ?? newCanvasAssetId(),
    name: opts.canvas.name?.trim() || "Canvas",
    category: opts.canvas.category,
    durationMs: Math.max(500, opts.durationMs ?? 4000),
    blendMode: opts.blendMode,
    canvas: {
      ...opts.canvas,
      params: defaultCanvasParams(opts.canvas.params),
      runtimeError: opts.canvas.runtimeError ?? null,
    },
  };
}

/**
 * Ensure every timeline canvas clip has a reusable library asset.
 * Existing projects that only stored canvas clips get assets on load.
 */
export function ensureProjectCanvasLibrary(
  project: ProjectDocument,
): ProjectDocument {
  const canvasIndex = [...(project.canvasIndex ?? [])];
  const byId = new Map(canvasIndex.map((a) => [a.id, a] as const));
  let tracksChanged = false;
  const tracks: Track[] = project.tracks.map((track) => {
    let clipChanged = false;
    const clips = track.clips.map((clip) => {
      if (clip.kind !== "canvas" || !clip.canvas) return clip;
      const existingId =
        clip.canvasAssetId && byId.has(clip.canvasAssetId)
          ? clip.canvasAssetId
          : undefined;
      const asset = canvasAssetFromClip(clip, existingId);
      if (!asset) return clip;
      if (!byId.has(asset.id)) {
        canvasIndex.push(asset);
        byId.set(asset.id, asset);
      } else {
        const prev = byId.get(asset.id)!;
        const next = {
          ...prev,
          name: asset.name,
          category: asset.category,
          canvas: asset.canvas,
          blendMode: asset.blendMode ?? prev.blendMode,
        };
        byId.set(asset.id, next);
        const idx = canvasIndex.findIndex((a) => a.id === asset.id);
        if (idx >= 0) canvasIndex[idx] = next;
      }
      if (clip.canvasAssetId !== asset.id) {
        clipChanged = true;
        tracksChanged = true;
        return { ...clip, canvasAssetId: asset.id };
      }
      return clip;
    });
    return clipChanged ? { ...track, clips } : track;
  });

  const indexChanged =
    JSON.stringify(canvasIndex) !== JSON.stringify(project.canvasIndex ?? []);
  if (!tracksChanged && !indexChanged) return project;
  return {
    ...project,
    tracks: tracksChanged ? tracks : project.tracks,
    canvasIndex,
  };
}

export function findCanvasAsset(
  project: ProjectDocument,
  assetId: string,
): CanvasAssetRef | undefined {
  return (project.canvasIndex ?? []).find((a) => a.id === assetId);
}
