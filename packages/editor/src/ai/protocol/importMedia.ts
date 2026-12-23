import { getPlatform } from "@indiecut/platform";
import { importMediaFile } from "../../media/importMedia";
import { fileBaseName, guessKindFromExt } from "../../media/paths";
import { getEditorStore } from "../../store/editorStore";
import { markBatchDirty, type MutationBatch } from "../tools/mutationBatch";
import type { ToolResult } from "../tools/types";
import { isToolResult, resolveAgentFilePath } from "./readAgentJsonFile";

export const MAX_IMPORT_MEDIA_PATHS = 16;

const SUPPORTED_KINDS =
  "image, video (including GIF), audio, or glb/gltf";

export type ImportedMediaItem = {
  mediaId: string;
  name: string;
  kind: string;
  durationMs: number;
  width?: number;
  height?: number;
  hasAudio?: boolean;
  path: string;
};

function fail(
  summary: string,
  data: Record<string, unknown>,
): ToolResult {
  return { ok: false, summary, data };
}

/** Strip file:// URLs so agents can pass either a path or a file URL. */
export function normalizeImportMediaPath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.toLowerCase().startsWith("file:")) return trimmed;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "file:") return trimmed;
    return decodeURIComponent(url.pathname);
  } catch {
    return trimmed;
  }
}

function collectImportPaths(
  input: Record<string, unknown>,
): string[] | ToolResult {
  const hasPath = input.path !== undefined;
  const hasPaths = input.paths !== undefined;
  if (hasPath && hasPaths) {
    return fail("Pass path or paths, not both", {
      error: "path_and_paths",
    });
  }
  if (!hasPath && !hasPaths) {
    return fail("path or paths is required", {
      error: "missing_path",
    });
  }

  const raw: unknown[] = hasPaths
    ? Array.isArray(input.paths)
      ? input.paths
      : [input.paths]
    : [input.path];

  if (hasPaths && !Array.isArray(input.paths)) {
    return fail("paths must be an array of file paths", {
      error: "invalid_paths",
    });
  }

  const paths: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string" || !item.trim()) {
      return fail("Each path must be a non-empty string", {
        error: "invalid_path",
      });
    }
    paths.push(normalizeImportMediaPath(item));
  }

  if (paths.length === 0) {
    return fail("paths must contain at least one file", {
      error: "missing_path",
    });
  }
  if (paths.length > MAX_IMPORT_MEDIA_PATHS) {
    return fail(
      `Import at most ${MAX_IMPORT_MEDIA_PATHS} files per call`,
      {
        error: "too_many_paths",
        max: MAX_IMPORT_MEDIA_PATHS,
        count: paths.length,
      },
    );
  }
  return paths;
}

function summarizeAsset(asset: {
  id: string;
  name: string;
  kind: string;
  durationMs: number;
  width?: number;
  height?: number;
  hasAudio?: boolean;
  path: string;
}): ImportedMediaItem {
  return {
    mediaId: asset.id,
    name: asset.name,
    kind: asset.kind,
    durationMs: asset.durationMs,
    width: asset.width,
    height: asset.height,
    hasAudio: asset.hasAudio,
    path: asset.path,
  };
}

/**
 * Copy local image/video/audio/glb/gltf files into the open project media library.
 * Does not place clips — callers use timeline_edit insertMedia after import.
 */
export async function executeImportMedia(
  input: Record<string, unknown>,
  batch: MutationBatch,
  signal?: AbortSignal,
): Promise<ToolResult> {
  const collected = collectImportPaths(input);
  if (!Array.isArray(collected)) return collected;

  const projectPath = getEditorStore().project.projectPath;
  if (!projectPath) {
    return fail("Save or open a project before importing media", {
      error: "no_project",
    });
  }

  const bridge = getPlatform();
  if (!bridge?.fs?.pathExists || !bridge.fs.copyFile) {
    return fail("Media import requires a host that can copy local files", {
      error: "fs_unavailable",
    });
  }

  const imported: ImportedMediaItem[] = [];
  const failed: Array<{ path: string; error: string }> = [];

  for (const rawPath of collected) {
    if (signal?.aborted) {
      return fail("Import aborted", {
        error: "aborted",
        imported,
        failed,
      });
    }

    if (/^https?:\/\//i.test(rawPath)) {
      failed.push({
        path: rawPath,
        error:
          "http(s) URLs are not supported — download the file locally, then pass that path",
      });
      continue;
    }

    const resolved = resolveAgentFilePath(rawPath);
    if (isToolResult(resolved)) {
      failed.push({
        path: rawPath,
        error: resolved.summary,
      });
      continue;
    }

    const kind = guessKindFromExt(resolved);
    if (!kind) {
      failed.push({
        path: rawPath,
        error: `Unsupported file type. Import ${SUPPORTED_KINDS} files.`,
      });
      continue;
    }

    let exists = false;
    try {
      exists = await bridge.fs.pathExists(resolved);
    } catch (err) {
      failed.push({
        path: rawPath,
        error: err instanceof Error ? err.message : String(err),
      });
      continue;
    }
    if (!exists) {
      failed.push({
        path: rawPath,
        error: `File not found: ${resolved}`,
      });
      continue;
    }

    try {
      const asset = await importMediaFile(resolved);
      imported.push(summarizeAsset(asset));
      batch.importedMediaIds.push(asset.id);
      markBatchDirty(batch, `Import ${fileBaseName(resolved)}`);
    } catch (err) {
      failed.push({
        path: rawPath,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (imported.length === 0) {
    return fail(
      failed[0]?.error ?? "Could not import media",
      {
        error: "import_failed",
        imported,
        failed,
      },
    );
  }

  const mediaIds = imported.map((item) => item.mediaId);
  const next =
    mediaIds.length === 1
      ? `Place audio/video/image with timeline_edit insertMedia { mediaId: "${mediaIds[0]}" }. Load glb/gltf in a three program with utils.getModel(mediaId).`
      : `Place audio/video/image with timeline_edit insertMedia using each mediaId. Load glb/gltf with utils.getModel(mediaId).`;

  if (failed.length > 0) {
    return {
      ok: false,
      summary: `Imported ${imported.length} file(s); ${failed.length} failed. ${next}`,
      data: {
        error: "partial_import",
        mediaIds,
        media: imported,
        failed,
        next: "timeline_edit insertMedia",
      },
      mutated: true,
    };
  }

  return {
    ok: true,
    summary:
      imported.length === 1
        ? `Imported ${imported[0]!.name} as ${imported[0]!.mediaId}. ${next}`
        : `Imported ${imported.length} files. ${next}`,
    data: {
      mediaIds,
      media: imported,
      next: "timeline_edit insertMedia",
    },
    mutated: true,
  };
}
