import { getPlatform } from "@indiecut/platform";
import { resolveMediaAbsolutePath } from "../project/mediaPath";
import { saveProjectNow } from "../project/session";
import type { CanvasAssetRef, MediaAssetRef, ThreeAssetRef } from "../project/types";
import { getEditorStore } from "../store/editorStore";

function isProjectLocalPath(storedPath: string): boolean {
  const n = storedPath.replace(/\\/g, "/");
  return (
    n.startsWith("media/") ||
    n.startsWith("thumbs/") ||
    n.startsWith("proxies/") ||
    n.startsWith("peaks/") ||
    n.startsWith("transcripts/")
  );
}

async function unlinkQuiet(absPath: string): Promise<void> {
  try {
    await getPlatform()?.fs?.unlink?.(absPath);
  } catch {
    /* best-effort */
  }
}

async function unlinkAssetFiles(
  projectPath: string,
  asset: MediaAssetRef,
): Promise<void> {
  const rels = [
    asset.path,
    asset.thumbPath,
    asset.proxyPath,
    asset.peaksPath,
    asset.transcriptPath,
  ].filter((p): p is string => !!p && isProjectLocalPath(p));

  await Promise.all(
    rels.map((storedPath) =>
      unlinkQuiet(resolveMediaAbsolutePath({ projectPath, storedPath })),
    ),
  );
}

function countTimelineUses(
  tracks: {
    clips: { mediaId?: string; canvasAssetId?: string; threeAssetId?: string }[];
  }[],
  mediaIds: Set<string>,
  canvasIds: Set<string>,
  threeIds: Set<string>,
): number {
  let used = 0;
  for (const track of tracks) {
    for (const clip of track.clips) {
      if (clip.mediaId && mediaIds.has(clip.mediaId)) used += 1;
      if (clip.canvasAssetId && canvasIds.has(clip.canvasAssetId)) used += 1;
      if (clip.threeAssetId && threeIds.has(clip.threeAssetId)) used += 1;
    }
  }
  return used;
}

/** Confirm + remove media from the bin, timeline clips, and project-local files. */
export async function deleteMediaAsset(assetId: string): Promise<boolean> {
  return deleteMediaAssets([assetId]);
}

/** Confirm once, then delete every selected bin asset (media, canvas, or three). */
export async function deleteMediaAssets(assetIds: string[]): Promise<boolean> {
  const store = getEditorStore();
  const unique = [...new Set(assetIds)];
  const assets = unique
    .map((id) => store.project.mediaIndex.find((m) => m.id === id))
    .filter((m): m is MediaAssetRef => Boolean(m));
  const canvases = unique
    .map((id) => (store.project.canvasIndex ?? []).find((c) => c.id === id))
    .filter((c): c is CanvasAssetRef => Boolean(c));
  const threes = unique
    .map((id) => (store.project.threeIndex ?? []).find((c) => c.id === id))
    .filter((c): c is ThreeAssetRef => Boolean(c));
  if (assets.length === 0 && canvases.length === 0 && threes.length === 0) {
    return false;
  }

  const mediaIds = new Set(assets.map((a) => a.id));
  const canvasIds = new Set(canvases.map((c) => c.id));
  const threeIds = new Set(threes.map((c) => c.id));
  const used = countTimelineUses(
    store.project.tracks,
    mediaIds,
    canvasIds,
    threeIds,
  );
  const total = assets.length + canvases.length + threes.length;
  const names =
    total === 1
      ? `“${assets[0]?.name ?? canvases[0]?.name ?? threes[0]?.name}”`
      : `${total} items`;
  const message =
    used > 0
      ? `${names} ${total === 1 ? "is" : "are"} used by ${used} clip${used === 1 ? "" : "s"} on the timeline. Delete ${total === 1 ? "it" : "them"} and remove those clips?`
      : total === 1
        ? `Delete ${names} from this project?`
        : `Delete ${names} from this project?`;
  if (!window.confirm(message)) return false;

  const projectPath = store.project.projectPath;
  for (const asset of assets) {
    store.removeMediaAsset(asset.id);
  }
  for (const canvas of canvases) {
    store.removeCanvasAsset(canvas.id);
  }
  for (const three of threes) {
    store.removeThreeAsset(three.id);
  }

  if (projectPath && assets.length > 0) {
    await Promise.all(assets.map((asset) => unlinkAssetFiles(projectPath, asset)));
    try {
      await saveProjectNow();
    } catch (err) {
      console.error("Failed to persist project after media delete", err);
    }
  }

  return true;
}
