/**
 * Persisted word-level STT for media assets (ElevenLabs / Whisper).
 * Times in the JSON are media-local (0 = start of the file).
 */

import { getPlatform } from "@indiecut/platform";
import { resolveMediaAbsolutePath } from "../project/mediaPath";
import { saveProjectNow } from "../project/session";
import type { MediaAssetRef } from "../project/types";
import { getEditorStore } from "../store/editorStore";
import { transcriptRelPath } from "./paths";

export type MediaTranscriptWord = {
  text: string;
  /** Media-local ms from file start. */
  startMs: number;
  endMs: number;
};

export type MediaTranscriptV1 = {
  version: 1;
  mediaId: string;
  provider: string;
  text: string;
  words: MediaTranscriptWord[];
  /** Wall-clock ms when STT was written. */
  createdAtMs: number;
};

export function filterWordsInRange(
  words: MediaTranscriptWord[],
  startMs: number,
  endMs: number,
): MediaTranscriptWord[] {
  return words.filter((w) => w.endMs > startMs && w.startMs < endMs);
}

/** Map media-local words onto the sequence using a timeline clip. */
export function wordsToSequenceAbsolute(
  words: MediaTranscriptWord[],
  clip: { startMs: number; inMs: number },
): MediaTranscriptWord[] {
  const delta = clip.startMs - clip.inMs;
  return words.map((w) => ({
    text: w.text,
    startMs: Math.round(w.startMs + delta),
    endMs: Math.round(w.endMs + delta),
  }));
}

export async function loadMediaTranscript(
  asset: MediaAssetRef,
  projectPath: string,
): Promise<MediaTranscriptV1 | null> {
  const rel = asset.transcriptPath;
  if (!rel) return null;
  const bridge = getPlatform();
  if (!bridge?.fs?.readFile) return null;
  try {
    const abs = resolveMediaAbsolutePath({ projectPath, storedPath: rel });
    const bytes = await bridge.fs.readFile(abs);
    const raw = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(raw) as Partial<MediaTranscriptV1>;
    if (parsed.version !== 1 || !Array.isArray(parsed.words)) return null;
    const words: MediaTranscriptWord[] = [];
    for (const w of parsed.words) {
      if (!w || typeof w.text !== "string") continue;
      const text = w.text.trim();
      if (!text) continue;
      const startMs =
        typeof w.startMs === "number" && Number.isFinite(w.startMs)
          ? Math.max(0, Math.round(w.startMs))
          : 0;
      const endMs =
        typeof w.endMs === "number" && Number.isFinite(w.endMs)
          ? Math.max(startMs, Math.round(w.endMs))
          : startMs;
      words.push({ text, startMs, endMs });
    }
    return {
      version: 1,
      mediaId: typeof parsed.mediaId === "string" ? parsed.mediaId : asset.id,
      provider: typeof parsed.provider === "string" ? parsed.provider : "unknown",
      text: typeof parsed.text === "string" ? parsed.text : words.map((w) => w.text).join(" "),
      words,
      createdAtMs:
        typeof parsed.createdAtMs === "number" && Number.isFinite(parsed.createdAtMs)
          ? parsed.createdAtMs
          : 0,
    };
  } catch (err) {
    console.warn("loadMediaTranscript failed", asset.id, err);
    return null;
  }
}

export async function saveMediaTranscript(args: {
  assetId: string;
  provider: string;
  text: string;
  words: MediaTranscriptWord[];
}): Promise<MediaTranscriptV1 | null> {
  const bridge = getPlatform();
  if (!bridge?.fs?.writeProjectFile) return null;
  const store = getEditorStore();
  const projectPath = store.project.projectPath;
  if (!projectPath) return null;

  const rel = transcriptRelPath(args.assetId);
  const doc: MediaTranscriptV1 = {
    version: 1,
    mediaId: args.assetId,
    provider: args.provider,
    text: args.text,
    words: args.words,
    createdAtMs: Date.now(),
  };

  await bridge.fs.writeProjectFile(
    projectPath,
    rel,
    JSON.stringify(doc, null, 2),
    "utf8",
  );
  store.patchMediaAsset(args.assetId, { transcriptPath: rel });
  try {
    await saveProjectNow();
  } catch (err) {
    console.error("Failed to persist project after transcript save", err);
  }
  return doc;
}

/** Drop transcript pointer (and best-effort file) when media audio is replaced. */
export async function clearMediaTranscript(assetId: string): Promise<void> {
  const store = getEditorStore();
  const asset = store.project.mediaIndex.find((m) => m.id === assetId);
  if (!asset?.transcriptPath) return;
  const projectPath = store.project.projectPath;
  const rel = asset.transcriptPath;
  store.patchMediaAsset(assetId, { transcriptPath: undefined });
  if (projectPath) {
    try {
      const abs = resolveMediaAbsolutePath({
        projectPath,
        storedPath: rel,
      });
      await getPlatform()?.fs?.unlink?.(abs);
    } catch {
      /* best-effort */
    }
  }
}
