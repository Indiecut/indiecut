import { getPlatform } from "@indiecut/platform";
import { timelineDurationMs } from "../../engine/time";
import { runExport } from "../../export/runExport";
import type { ExportSettings } from "../../export/types";
import { getEditorStore } from "../../store/editorStore";
import { executeCaptureStoryboard } from "./captureTools";
import { executeInspectAudioMix } from "./inspectAudioMix";
import type { ToolResult } from "./types";

/**
 * Agent verify pass: timeline integrity, mixed-audio peaks, storyboard frames,
 * and an optional draft MP4 when the host can export.
 */
export async function executeRenderPreview(
  input: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<ToolResult> {
  const store = getEditorStore();
  const project = store.project;
  const durationMs = timelineDurationMs(project.tracks);
  const startMs =
    typeof input.startMs === "number" && Number.isFinite(input.startMs)
      ? Math.max(0, input.startMs)
      : 0;
  const endMs =
    typeof input.endMs === "number" && Number.isFinite(input.endMs)
      ? Math.min(durationMs, Math.max(startMs, input.endMs))
      : durationMs;

  const audio = await executeInspectAudioMix({ startMs, endMs });
  const storyboard = await executeCaptureStoryboard(
    {
      startMs,
      endMs: Math.max(startMs + 1, endMs),
      frames: 4,
      maxWidth: 640,
    },
    signal,
  );

  const data: Record<string, unknown> = {
    durationMs,
    startMs,
    endMs,
    trackCount: project.tracks.length,
    clipCount: project.tracks.reduce((n, t) => n + t.clips.length, 0),
    audioMix: audio.data,
    storyboard: storyboard.ok
      ? { ok: true, summary: storyboard.summary }
      : { ok: false, summary: storyboard.summary, data: storyboard.data },
  };

  const wantEncode = input.encode === true;
  const bridge = getPlatform();
  if (wantEncode && bridge?.exportStream && bridge.fs?.getAppSupportPath) {
    try {
      const folder = `${(await bridge.fs.getAppSupportPath()).replace(/[/\\]+$/, "")}/mcp-preview`;
      await bridge.fs.mkdirp?.(folder);
      const settings: ExportSettings = {
        title: `preview_${Date.now().toString(36)}`,
        exportToPath: folder,
        videoEnabled: true,
        resolution: "720P",
        bitRate: "lower",
        codec: "h264",
        format: "mp4",
        frameRate: 24,
        colorSpaceLabel: "SDR - Rec.709",
        audioEnabled: true,
      };
      store.setExportPhase("exporting");
      try {
        const exported = await runExport({
          project,
          settings,
          signal,
        });
        data.encode = {
          ok: true,
          path: exported.finalPath,
          bytesWritten: exported.bytesWritten,
        };
      } finally {
        store.setExportPhase("settings");
      }
    } catch (err) {
      data.encode = {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  } else {
    data.encode = {
      ok: false,
      skipped: true,
      reason: wantEncode
        ? "Draft encode needs the desktop export host"
        : "encode:false",
    };
  }

  const contentBlocks = storyboard.contentBlocks;
  return {
    ok: audio.ok && storyboard.ok,
    summary: `Preview ${Math.round(startMs)}–${Math.round(endMs)}ms`,
    data,
    contentBlocks,
  };
}
