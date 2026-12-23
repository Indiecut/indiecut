import type {
  BlendMode,
  Clip,
  ProjectDocument,
  ThreeAssetRef,
  ThreeClipParams,
  Track,
} from "../project/types";
import { normalizeThreeParams } from "./threeProgram";

function newThreeAssetId(): string {
  return `three_${Math.random().toString(36).slice(2, 10)}`;
}

export function threeAssetFromClip(
  clip: Clip,
  existingId?: string,
): ThreeAssetRef | null {
  if (clip.kind !== "three" || !clip.three) return null;
  const three = normalizeThreeParams(clip.three);
  return {
    id: existingId || clip.threeAssetId || newThreeAssetId(),
    name: three.name?.trim() || "Three.js",
    durationMs: Math.max(500, clip.durationMs || 8000),
    blendMode: clip.blendMode,
    three,
  };
}

export function threeAssetFromParams(opts: {
  three: ThreeClipParams;
  durationMs?: number;
  blendMode?: BlendMode;
  id?: string;
}): ThreeAssetRef {
  const three = normalizeThreeParams(opts.three);
  return {
    id: opts.id ?? newThreeAssetId(),
    name: three.name?.trim() || "Three.js",
    durationMs: Math.max(500, opts.durationMs ?? 8000),
    blendMode: opts.blendMode,
    three,
  };
}

export function ensureProjectThreeLibrary(
  project: ProjectDocument,
): ProjectDocument {
  const threeIndex = [...(project.threeIndex ?? [])];
  const byId = new Map(threeIndex.map((a) => [a.id, a] as const));
  const refCount = new Map<string, number>();
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      if (clip.kind === "three" && clip.threeAssetId) {
        refCount.set(clip.threeAssetId, (refCount.get(clip.threeAssetId) ?? 0) + 1);
      }
    }
  }
  let tracksChanged = false;
  const tracks: Track[] = project.tracks.map((track) => {
    let clipChanged = false;
    const clips = track.clips.map((clip) => {
      if (clip.kind !== "three" || !clip.three) return clip;
      const existingId =
        clip.threeAssetId && byId.has(clip.threeAssetId)
          ? clip.threeAssetId
          : undefined;
      const asset = threeAssetFromClip(clip, existingId);
      if (!asset) return clip;
      if (!byId.has(asset.id)) {
        threeIndex.push(asset);
        byId.set(asset.id, asset);
      } else if ((refCount.get(asset.id) ?? 0) <= 1) {
        const prev = byId.get(asset.id)!;
        const next = {
          ...prev,
          name: asset.name,
          three: asset.three,
          blendMode: asset.blendMode ?? prev.blendMode,
        };
        byId.set(asset.id, next);
        const idx = threeIndex.findIndex((a) => a.id === asset.id);
        if (idx >= 0) threeIndex[idx] = next;
      }
      if (clip.threeAssetId !== asset.id) {
        clipChanged = true;
        tracksChanged = true;
        return { ...clip, threeAssetId: asset.id };
      }
      return clip;
    });
    return clipChanged ? { ...track, clips } : track;
  });

  const indexChanged =
    JSON.stringify(threeIndex) !== JSON.stringify(project.threeIndex ?? []);
  if (!tracksChanged && !indexChanged) {
    return project.threeIndex ? project : { ...project, threeIndex };
  }
  return {
    ...project,
    tracks: tracksChanged ? tracks : project.tracks,
    threeIndex,
  };
}

export function findThreeAsset(
  project: ProjectDocument,
  assetId: string,
): ThreeAssetRef | undefined {
  return (project.threeIndex ?? []).find((a) => a.id === assetId);
}
