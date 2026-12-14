import type { CanvasAssetRef, MediaAssetRef, ProjectDocument } from "../project/types";
import { getEditorStore } from "../store/editorStore";

export const MEDIA_NOTES_MAX = 16_000;

export type MediaNotesSource = "media" | "canvas";

export type MediaNotesAsset = {
  id: string;
  name: string;
  source: MediaNotesSource;
  kind: string;
  notes: string;
  hasNotes: boolean;
};

export function normalizeMediaNotes(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const text = raw.replace(/\r\n/g, "\n");
  if (!text.trim()) return undefined;
  return text.length > MEDIA_NOTES_MAX ? text.slice(0, MEDIA_NOTES_MAX) : text;
}

export function findBinNotesAsset(
  project: ProjectDocument,
  assetId: string,
):
  | { source: "media"; asset: MediaAssetRef }
  | { source: "canvas"; asset: CanvasAssetRef }
  | null {
  const media = project.mediaIndex.find((m) => m.id === assetId);
  if (media) return { source: "media", asset: media };
  const canvas = (project.canvasIndex ?? []).find((c) => c.id === assetId);
  if (canvas) return { source: "canvas", asset: canvas };
  return null;
}

export function notesForClip(
  project: ProjectDocument,
  clip: { mediaId?: string; canvasAssetId?: string },
): string | undefined {
  if (clip.mediaId) {
    const media = project.mediaIndex.find((m) => m.id === clip.mediaId);
    return media?.notes;
  }
  if (clip.canvasAssetId) {
    const canvas = (project.canvasIndex ?? []).find(
      (c) => c.id === clip.canvasAssetId,
    );
    return canvas?.notes;
  }
  return undefined;
}

function toNotesAsset(
  source: MediaNotesSource,
  asset: MediaAssetRef | CanvasAssetRef,
): MediaNotesAsset {
  const notes = asset.notes ?? "";
  return {
    id: asset.id,
    name: asset.name,
    source,
    kind: source === "canvas" ? "canvas" : (asset as MediaAssetRef).kind,
    notes,
    hasNotes: Boolean(notes.trim()),
  };
}

export function listMediaNotes(opts?: {
  mediaId?: string;
  withNotesOnly?: boolean;
}): MediaNotesAsset[] {
  const project = getEditorStore().project;
  const mediaId = opts?.mediaId?.trim();
  const rows: MediaNotesAsset[] = [
    ...project.mediaIndex.map((m) => toNotesAsset("media", m)),
    ...(project.canvasIndex ?? []).map((c) => toNotesAsset("canvas", c)),
  ];
  const filtered = mediaId ? rows.filter((r) => r.id === mediaId) : rows;
  if (opts?.withNotesOnly) return filtered.filter((r) => r.hasNotes);
  return filtered;
}

export function readMediaNotes(mediaId?: string): {
  ok: true;
  items: MediaNotesAsset[];
} | { ok: false; error: string; mediaId?: string } {
  const id = mediaId?.trim();
  if (id) {
    const found = findBinNotesAsset(getEditorStore().project, id);
    if (!found) return { ok: false, error: "unknown_media", mediaId: id };
    return { ok: true, items: [toNotesAsset(found.source, found.asset)] };
  }
  const selected = getEditorStore().selectedMediaId;
  if (selected && findBinNotesAsset(getEditorStore().project, selected)) {
    return readMediaNotes(selected);
  }
  return { ok: true, items: listMediaNotes({ withNotesOnly: true }) };
}

export function writeMediaNotes(
  mediaId: string,
  notes: unknown,
):
  | { ok: true; item: MediaNotesAsset }
  | { ok: false; error: string; mediaId?: string } {
  const id = mediaId.trim();
  if (!id) return { ok: false, error: "missing_mediaId" };
  const store = getEditorStore();
  const found = findBinNotesAsset(store.project, id);
  if (!found) return { ok: false, error: "unknown_media", mediaId: id };
  const next = normalizeMediaNotes(notes);
  if (found.source === "media") {
    store.patchMediaAsset(id, { notes: next });
  } else {
    store.patchCanvasAsset(id, { notes: next });
  }
  const updated = findBinNotesAsset(store.project, id);
  if (!updated) return { ok: false, error: "unknown_media", mediaId: id };
  return { ok: true, item: toNotesAsset(updated.source, updated.asset) };
}

export function snapshotMediaNotes(
  project: ProjectDocument = getEditorStore().project,
): Record<string, string | null> {
  const notes: Record<string, string | null> = {};
  for (const media of project.mediaIndex) {
    notes[media.id] = media.notes ?? null;
  }
  for (const canvas of project.canvasIndex ?? []) {
    notes[canvas.id] = canvas.notes ?? null;
  }
  return notes;
}

export function applyMediaNotesSnapshot(
  notes: Record<string, string | null> | undefined,
): void {
  if (!notes) return;
  const store = getEditorStore();
  for (const media of store.project.mediaIndex) {
    if (!(media.id in notes)) continue;
    const next = notes[media.id] ?? undefined;
    if ((media.notes ?? undefined) === next) continue;
    store.patchMediaAsset(media.id, { notes: next });
  }
  for (const canvas of store.project.canvasIndex ?? []) {
    if (!(canvas.id in notes)) continue;
    const next = notes[canvas.id] ?? undefined;
    if ((canvas.notes ?? undefined) === next) continue;
    store.patchCanvasAsset(canvas.id, { notes: next });
  }
}
