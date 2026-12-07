import { Quality } from "mediabunny";
import { sizeForAspectAndMode } from "../project/resolveProjectCanvas";
import type { AspectRatio } from "../project/types";
import type { ExportQualityConfig } from "./exportWorkerProtocol";
import type {
  ExportBitRate,
  ExportFrameRate,
  ExportResolution,
  ExportSettings,
} from "./types";

export type ResolvedExportProfile = {
  width: number;
  height: number;
  fps: ExportFrameRate;
  videoQuality: Quality;
  audioQuality: Quality;
  videoQualityConfig: ExportQualityConfig;
  audioQualityConfig: ExportQualityConfig;
  /** Approximate bits/sec for size estimates */
  videoBitrateApprox: number;
  audioBitrateApprox: number;
};

/** Landscape reference sizes — long edge drives portrait / square exports. */
const RESOLUTION_LONG_EDGE: Record<ExportResolution, number> = {
  "720P": 1280,
  "1080P": 1920,
  "2K": 2560,
  "4K": 3840,
};

export type ExportProfileProject = {
  aspectRatio?: AspectRatio;
  width?: number;
  height?: number;
};

/** Scale named/approx bitrates for large canvases (4K needs more than 1080p). */
function scaleBitrateForResolution(
  bitrate: number,
  resolution: ExportResolution,
): number {
  switch (resolution) {
    case "4K":
      return Math.round(bitrate * 2.5);
    case "2K":
      return Math.round(bitrate * 1.5);
    default:
      return bitrate;
  }
}

/** Map bit rate labels → MediaBunny Quality + estimate bitrate. */
export function qualityForBitRate(bitRate: ExportBitRate): {
  video: Quality;
  audio: Quality;
  videoConfig: ExportQualityConfig;
  audioConfig: ExportQualityConfig;
  videoBitrateApprox: number;
  audioBitrateApprox: number;
} {
  switch (bitRate) {
    case "lower":
      return {
        video: new Quality("low"),
        audio: new Quality("medium"),
        videoConfig: { kind: "named", name: "low" },
        audioConfig: { kind: "named", name: "medium" },
        videoBitrateApprox: 2_500_000,
        audioBitrateApprox: 128_000,
      };
    case "higher":
      return {
        video: new Quality({ bitrate: 12_000_000 }),
        audio: new Quality({ bitrate: 192_000 }),
        videoConfig: { kind: "bitrate", bitrate: 12_000_000 },
        audioConfig: { kind: "bitrate", bitrate: 192_000 },
        videoBitrateApprox: 12_000_000,
        audioBitrateApprox: 192_000,
      };
    case "recommended":
    default:
      return {
        video: new Quality("high"),
        audio: new Quality("high"),
        videoConfig: { kind: "named", name: "high" },
        audioConfig: { kind: "named", name: "high" },
        videoBitrateApprox: 8_000_000,
        audioBitrateApprox: 160_000,
      };
  }
}

function aspectHintForExport(project?: ExportProfileProject): string {
  if (project?.aspectRatio && String(project.aspectRatio).trim()) {
    return String(project.aspectRatio).trim();
  }
  if (
    typeof project?.width === "number" &&
    project.width > 0 &&
    typeof project?.height === "number" &&
    project.height > 0
  ) {
    return `${Math.round(project.width)}:${Math.round(project.height)}`;
  }
  return "16:9";
}

export function resolveExportProfile(
  settings: Pick<ExportSettings, "resolution" | "bitRate" | "frameRate">,
  project?: ExportProfileProject,
): ResolvedExportProfile {
  const longEdge =
    RESOLUTION_LONG_EDGE[settings.resolution] ?? RESOLUTION_LONG_EDGE["1080P"];
  const size = sizeForAspectAndMode(
    aspectHintForExport(project),
    "adapted",
    longEdge,
  );
  const q = qualityForBitRate(settings.bitRate);
  const videoBitrateApprox = scaleBitrateForResolution(
    q.videoBitrateApprox,
    settings.resolution,
  );
  // Prefer explicit bitrate for 2K/4K so Quality("high") does not under-encode.
  const videoQualityConfig: ExportQualityConfig =
    settings.resolution === "4K" || settings.resolution === "2K"
      ? { kind: "bitrate", bitrate: videoBitrateApprox }
      : q.videoConfig;
  const videoQuality =
    videoQualityConfig.kind === "bitrate"
      ? new Quality({ bitrate: videoQualityConfig.bitrate })
      : q.video;
  return {
    width: size.width,
    height: size.height,
    fps: settings.frameRate,
    videoQuality,
    audioQuality: q.audio,
    videoQualityConfig,
    audioQualityConfig: q.audioConfig,
    videoBitrateApprox,
    audioBitrateApprox: q.audioBitrateApprox,
  };
}

export function defaultExportSettings(
  projectTitle: string,
  projectPath: string,
  projectFps: number,
): ExportSettings {
  // Prefer 24/25/30 for faster defaults; user can still pick 60 in the modal.
  const fps: ExportFrameRate =
    projectFps === 24 || projectFps === 25 || projectFps === 30
      ? projectFps
      : 30;
  const exportTo =
    projectPath.length > 0 ? `${projectPath.replace(/[/\\]$/, "")}/exports` : "";
  return {
    title: projectTitle.trim() || "Untitled",
    exportToPath: exportTo,
    videoEnabled: true,
    resolution: "1080P",
    bitRate: "recommended",
    codec: "h264",
    format: "mp4",
    frameRate: fps,
    colorSpaceLabel: "SDR - Rec.709",
    audioEnabled: true,
  };
}
