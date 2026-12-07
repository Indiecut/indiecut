import { getPlatform } from "@indiecut/platform";
import { findClipInTracks } from "../../engine/timelineOps";
import {
  filterWordsInRange,
  loadMediaTranscript,
  saveMediaTranscript,
  wordsToSequenceAbsolute,
  type MediaTranscriptWord,
} from "../../media/mediaTranscript";
import type { MediaAssetRef } from "../../project/types";
import { resolveMediaAbsolutePath } from "../../project/mediaPath";
import { getEditorStore } from "../../store/editorStore";
import {
  resampleLinear,
  SPEECH_TARGET_SAMPLE_RATE,
} from "../captions/downmixToMono16k";
import { speechCaptureEngine } from "../captions/SpeechCaptureEngine";
import { getAiSecretsCached } from "../secrets/aiSecrets";
import { transcribeSpeech } from "../providers/elevenlabs";
import type { ToolResult } from "./types";

export type AudioAnalyzeMode = "silence" | "loudness" | "beats" | "words";

type CacheEntry = {
  key: string;
  result: Record<string, unknown>;
};

const sessionCache: CacheEntry[] = [];
const CACHE_LIMIT = 24;

let decodeCtx: AudioContext | null = null;

function getDecodeCtx(): AudioContext {
  if (!decodeCtx) decodeCtx = new AudioContext();
  return decodeCtx;
}

function cacheGet(key: string): Record<string, unknown> | null {
  const hit = sessionCache.find((e) => e.key === key);
  return hit?.result ?? null;
}

function cacheSet(key: string, result: Record<string, unknown>): void {
  sessionCache.unshift({ key, result });
  if (sessionCache.length > CACHE_LIMIT) sessionCache.length = CACHE_LIMIT;
}

function mixToMono(buffer: AudioBuffer): Float32Array {
  const len = buffer.length;
  const out = new Float32Array(len);
  const ch = buffer.numberOfChannels;
  if (ch === 1) {
    out.set(buffer.getChannelData(0));
    return out;
  }
  for (let c = 0; c < ch; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < len; i++) out[i]! += data[i]! / ch;
  }
  return out;
}

async function decodeAsset(
  asset: MediaAssetRef,
  projectPath: string,
): Promise<AudioBuffer | null> {
  const bridge = getPlatform();
  if (!bridge?.fs) return null;
  const abs = resolveMediaAbsolutePath({
    projectPath,
    storedPath: asset.path,
  });
  const bytes = await bridge.fs.readFile(abs);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  try {
    return await getDecodeCtx().decodeAudioData(copy.buffer);
  } catch (err) {
    console.warn("audio_analyze decode failed", asset.id, err);
    return null;
  }
}

function sliceMono(
  mono: Float32Array,
  sampleRate: number,
  startMs: number,
  endMs: number,
): { samples: Float32Array; offsetMs: number } {
  const start = Math.max(0, Math.floor((startMs / 1000) * sampleRate));
  const end = Math.min(mono.length, Math.ceil((endMs / 1000) * sampleRate));
  if (end <= start) {
    return { samples: new Float32Array(0), offsetMs: startMs };
  }
  return {
    samples: mono.subarray(start, end),
    offsetMs: (start / sampleRate) * 1000,
  };
}

function detectSilence(
  samples: Float32Array,
  sampleRate: number,
  offsetMs: number,
): Array<{ startMs: number; endMs: number }> {
  const thresholdDb = -34;
  const minDurationMs = 120;
  const threshold = Math.pow(10, thresholdDb / 20);
  const block = Math.max(1, Math.floor(sampleRate * 0.02));
  const minBlocks = Math.max(1, Math.ceil(minDurationMs / 20));

  const ranges: Array<{ startMs: number; endMs: number }> = [];
  let runStart = -1;
  let runBlocks = 0;

  for (let i = 0; i < samples.length; i += block) {
    let peak = 0;
    const end = Math.min(samples.length, i + block);
    for (let j = i; j < end; j++) {
      const a = Math.abs(samples[j]!);
      if (a > peak) peak = a;
    }
    const silent = peak < threshold;
    if (silent) {
      if (runStart < 0) runStart = i;
      runBlocks += 1;
    } else if (runStart >= 0) {
      if (runBlocks >= minBlocks) {
        ranges.push({
          startMs: Math.round(offsetMs + (runStart / sampleRate) * 1000),
          endMs: Math.round(offsetMs + (i / sampleRate) * 1000),
        });
      }
      runStart = -1;
      runBlocks = 0;
    }
  }
  if (runStart >= 0 && runBlocks >= minBlocks) {
    ranges.push({
      startMs: Math.round(offsetMs + (runStart / sampleRate) * 1000),
      endMs: Math.round(offsetMs + (samples.length / sampleRate) * 1000),
    });
  }
  return ranges;
}

function measureLoudness(
  samples: Float32Array,
): {
  peak: number;
  peakDb: number;
  rms: number;
  rmsDb: number;
  approxLufs: number;
} {
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]!;
    const a = Math.abs(s);
    if (a > peak) peak = a;
    sumSq += s * s;
  }
  const rms = samples.length > 0 ? Math.sqrt(sumSq / samples.length) : 0;
  const peakDb = peak > 0 ? 20 * Math.log10(peak) : -120;
  const rmsDb = rms > 0 ? 20 * Math.log10(rms) : -120;
  const approxLufs = rmsDb - 0.691;
  return {
    peak,
    peakDb: Math.round(peakDb * 10) / 10,
    rms,
    rmsDb: Math.round(rmsDb * 10) / 10,
    approxLufs: Math.round(approxLufs * 10) / 10,
  };
}

function detectBeats(
  samples: Float32Array,
  sampleRate: number,
  offsetMs: number,
): {
  bpm: number | null;
  confidence: number;
  onsetsMs: number[];
  beatsMs: number[];
} {
  const hop = Math.max(1, Math.floor(sampleRate * 0.01));
  const win = hop * 4;
  const flux: number[] = [];
  let prevMag = 0;
  for (let i = 0; i + win < samples.length; i += hop) {
    let energy = 0;
    for (let j = 0; j < win; j++) {
      const s = samples[i + j]!;
      energy += s * s;
    }
    const mag = Math.sqrt(energy / win);
    flux.push(Math.max(0, mag - prevMag));
    prevMag = mag;
  }
  if (flux.length < 8) {
    return { bpm: null, confidence: 0, onsetsMs: [], beatsMs: [] };
  }

  const sorted = [...flux].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const thresh = median * 1.6 + 1e-6;
  const onsetsMs: number[] = [];
  for (let i = 1; i < flux.length - 1; i++) {
    if (
      flux[i]! > thresh &&
      flux[i]! >= flux[i - 1]! &&
      flux[i]! >= flux[i + 1]!
    ) {
      onsetsMs.push(Math.round(offsetMs + i * hop * (1000 / sampleRate)));
    }
  }

  let bestLag = 0;
  let bestScore = 0;
  const minLag = Math.round((60 / 180) * (sampleRate / hop));
  const maxLag = Math.round((60 / 60) * (sampleRate / hop));
  for (let lag = minLag; lag <= maxLag; lag++) {
    let score = 0;
    for (let i = 0; i + lag < flux.length; i++) {
      score += flux[i]! * flux[i + lag]!;
    }
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }
  const bpm =
    bestLag > 0
      ? Math.round(((60 * sampleRate) / (bestLag * hop)) * 10) / 10
      : null;
  const periodMs = bpm ? 60_000 / bpm : 0;
  const beatsMs: number[] = [];
  if (bpm && onsetsMs.length > 0 && periodMs > 0) {
    let t = onsetsMs[0]!;
    const end = offsetMs + (samples.length / sampleRate) * 1000;
    while (t <= end) {
      beatsMs.push(Math.round(t));
      t += periodMs;
    }
  }
  const confidence =
    bestScore > 0 ? Math.min(1, bestScore / (flux.length * 0.01 + 1e-6)) : 0;

  return {
    bpm,
    confidence: Math.round(confidence * 100) / 100,
    onsetsMs: onsetsMs.slice(0, 500),
    beatsMs: beatsMs.slice(0, 500),
  };
}

async function analyzeWords(
  samples: Float32Array,
  sampleRate: number,
  offsetMs: number,
  signal?: AbortSignal,
): Promise<{
  words: Array<{ text: string; startMs: number; endMs: number }>;
  provider: string;
}> {
  const mono16k =
    sampleRate === SPEECH_TARGET_SAMPLE_RATE
      ? samples
      : resampleLinear({
          samples,
          fromRate: sampleRate,
          toRate: SPEECH_TARGET_SAMPLE_RATE,
        });

  const elevenKey = getAiSecretsCached().elevenLabsKey?.trim();
  if (elevenKey) {
    const transcript = await transcribeSpeech({
      apiKey: elevenKey,
      samples: mono16k,
      sampleRate: SPEECH_TARGET_SAMPLE_RATE,
      language: "auto",
      signal,
    });
    return {
      provider: "elevenlabs",
      words: transcript.words.map((w) => ({
        text: w.text,
        startMs: Math.round(offsetMs + w.startSec * 1000),
        endMs: Math.round(offsetMs + w.endSec * 1000),
      })),
    };
  }

  const result = await speechCaptureEngine.transcribe({
    audioData: mono16k,
    language: "auto",
  });
  return {
    provider: "whisper",
    words: result.spans.map((w) => ({
      text: w.text,
      startMs: Math.round(offsetMs + w.startSec * 1000),
      endMs: Math.round(offsetMs + w.endSec * 1000),
    })),
  };
}

type ResolvedAudioTarget = {
  asset: MediaAssetRef;
  /** Media-local range. */
  startMs: number;
  endMs: number;
  clipId?: string;
  clipStartMs?: number;
  clipInMs?: number;
};

function resolveMediaTarget(
  input: Record<string, unknown>,
): ResolvedAudioTarget | ToolResult {
  const store = getEditorStore();
  const project = store.project;
  const mediaId = typeof input.mediaId === "string" ? input.mediaId : "";
  const clipId = typeof input.clipId === "string" ? input.clipId : "";

  let asset: MediaAssetRef | undefined;
  let startMs =
    typeof input.startMs === "number" && Number.isFinite(input.startMs)
      ? Math.max(0, input.startMs)
      : 0;
  let endMs =
    typeof input.endMs === "number" && Number.isFinite(input.endMs)
      ? Math.max(0, input.endMs)
      : Number.POSITIVE_INFINITY;
  let resolvedClipId: string | undefined;
  let clipStartMs: number | undefined;
  let clipInMs: number | undefined;

  if (clipId) {
    const found = findClipInTracks(project.tracks, clipId);
    if (!found) {
      return {
        ok: false,
        summary: `Clip not found: ${clipId}`,
        data: { error: "clip_not_found", clipId },
      };
    }
    if (!found.clip.mediaId) {
      return {
        ok: false,
        summary: "Clip has no media",
        data: { error: "no_media", clipId },
      };
    }
    asset = project.mediaIndex.find((m) => m.id === found.clip.mediaId);
    resolvedClipId = found.clip.id;
    clipStartMs = found.clip.startMs;
    clipInMs = found.clip.inMs;
    if (!(typeof input.startMs === "number")) startMs = found.clip.inMs;
    if (!(typeof input.endMs === "number")) endMs = found.clip.outMs;
  } else if (mediaId) {
    asset = project.mediaIndex.find((m) => m.id === mediaId);
  }

  if (!asset) {
    return {
      ok: false,
      summary: "Provide mediaId or clipId for an audio/video asset",
      data: { error: "missing_target" },
    };
  }
  if (asset.kind !== "audio" && asset.kind !== "video") {
    return {
      ok: false,
      summary: `audio_analyze requires audio/video (got ${asset.kind})`,
      data: { error: "unsupported_media_kind", kind: asset.kind },
    };
  }
  if (!Number.isFinite(endMs) || endMs > asset.durationMs) {
    endMs = Math.max(asset.durationMs, startMs + 1);
  }
  if (endMs <= startMs) {
    return {
      ok: false,
      summary: "endMs must be greater than startMs",
      data: { error: "invalid_range" },
    };
  }
  return {
    asset,
    startMs,
    endMs,
    clipId: resolvedClipId,
    clipStartMs,
    clipInMs,
  };
}

function isFullAssetRange(
  asset: MediaAssetRef,
  startMs: number,
  endMs: number,
): boolean {
  return startMs <= 1 && endMs >= Math.max(0, asset.durationMs - 1);
}

function wordsResultPayload(args: {
  mediaId: string;
  startMs: number;
  endMs: number;
  words: MediaTranscriptWord[];
  provider: string;
  cached: boolean;
  persisted: boolean;
  clipId?: string;
  clipStartMs?: number;
  clipInMs?: number;
}): Record<string, unknown> {
  const mediaWords = args.words;
  const sequenceWords =
    typeof args.clipStartMs === "number" && typeof args.clipInMs === "number"
      ? wordsToSequenceAbsolute(mediaWords, {
          startMs: args.clipStartMs,
          inMs: args.clipInMs,
        })
      : undefined;

  return {
    mode: "words",
    mediaId: args.mediaId,
    startMs: args.startMs,
    endMs: args.endMs,
    words: mediaWords,
    /** Sequence-absolute times when analyzing via clipId (timeline edits). */
    sequenceWords,
    clipId: args.clipId,
    provider: args.provider,
    cached: args.cached,
    persisted: args.persisted,
  };
}

/**
 * Read-only audio analysis for agents: silence, loudness, beats, or STT words.
 */
export async function executeAudioAnalyze(
  input: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<ToolResult> {
  const modeRaw = typeof input.mode === "string" ? input.mode : "silence";
  const mode = modeRaw as AudioAnalyzeMode;
  if (!["silence", "loudness", "beats", "words"].includes(mode)) {
    return {
      ok: false,
      summary: `Unknown mode: ${modeRaw}. Use silence|loudness|beats|words`,
      data: { error: "unknown_mode", mode: modeRaw },
    };
  }

  const target = resolveMediaTarget(input);
  if ("ok" in target) return target;

  const store = getEditorStore();
  const projectPath = store.project.projectPath;
  if (!projectPath) {
    return {
      ok: false,
      summary: "Open a project before audio_analyze",
      data: { error: "no_project" },
    };
  }

  const forceRefresh = input.force === true;
  const cacheKey = `${mode}|${target.asset.id}|${Math.round(target.startMs)}|${Math.round(target.endMs)}`;
  if (!forceRefresh) {
    const cached = cacheGet(cacheKey);
    if (cached) {
      return {
        ok: true,
        summary: `Cached ${mode} for ${target.asset.name}`,
        data: { ...cached, cached: true },
      };
    }
  }

  if (mode === "words" && !forceRefresh) {
    const freshAsset =
      getEditorStore().project.mediaIndex.find((m) => m.id === target.asset.id) ??
      target.asset;
    const persisted = await loadMediaTranscript(freshAsset, projectPath);
    if (persisted) {
      const ranged = filterWordsInRange(
        persisted.words,
        target.startMs,
        target.endMs,
      );
      const data = wordsResultPayload({
        mediaId: target.asset.id,
        startMs: target.startMs,
        endMs: target.endMs,
        words: ranged,
        provider: persisted.provider,
        cached: true,
        persisted: true,
        clipId: target.clipId,
        clipStartMs: target.clipStartMs,
        clipInMs: target.clipInMs,
      });
      cacheSet(cacheKey, data);
      return {
        ok: true,
        summary: `${ranged.length} word timestamp(s) from saved transcript (${persisted.provider})`,
        data,
      };
    }
  }

  const buffer = await decodeAsset(target.asset, projectPath);
  if (!buffer) {
    return {
      ok: false,
      summary: `Could not decode audio for ${target.asset.id}`,
      data: { error: "decode_failed", mediaId: target.asset.id },
    };
  }

  const mono = mixToMono(buffer);
  const fullWordsRange =
    mode === "words" &&
    (forceRefresh ||
      isFullAssetRange(target.asset, target.startMs, target.endMs));
  // Persist only full-file STT. force:true always re-transcribes the whole asset.
  const sliceStartMs = fullWordsRange ? 0 : target.startMs;
  const sliceEndMs = fullWordsRange
    ? Math.max(target.asset.durationMs, target.endMs)
    : target.endMs;
  const { samples, offsetMs } = sliceMono(
    mono,
    buffer.sampleRate,
    sliceStartMs,
    sliceEndMs,
  );
  if (samples.length === 0) {
    return {
      ok: false,
      summary: "Empty audio range",
      data: { error: "empty_range" },
    };
  }

  try {
    if (mode === "silence") {
      const ranges = detectSilence(samples, buffer.sampleRate, offsetMs);
      const data = {
        mode,
        mediaId: target.asset.id,
        startMs: target.startMs,
        endMs: target.endMs,
        silence: ranges,
      };
      cacheSet(cacheKey, data);
      return {
        ok: true,
        summary: `${ranges.length} silence range(s)`,
        data,
      };
    }

    if (mode === "loudness") {
      const loudness = measureLoudness(samples);
      const data = {
        mode,
        mediaId: target.asset.id,
        startMs: target.startMs,
        endMs: target.endMs,
        loudness,
      };
      cacheSet(cacheKey, data);
      return {
        ok: true,
        summary: `Loudness ~${loudness.approxLufs} LUFS (approx), peak ${loudness.peakDb} dB`,
        data,
      };
    }

    if (mode === "beats") {
      const beats = detectBeats(samples, buffer.sampleRate, offsetMs);
      const data = {
        mode,
        mediaId: target.asset.id,
        startMs: target.startMs,
        endMs: target.endMs,
        ...beats,
      };
      cacheSet(cacheKey, data);
      return {
        ok: true,
        summary: beats.bpm
          ? `BPM ~${beats.bpm}, ${beats.beatsMs.length} beat markers`
          : `No clear tempo; ${beats.onsetsMs.length} onsets`,
        data,
      };
    }

    const { words: allWords, provider } = await analyzeWords(
      samples,
      buffer.sampleRate,
      offsetMs,
      signal,
    );
    const text = allWords.map((w) => w.text).join(" ");
    let persisted = false;
    if (fullWordsRange) {
      try {
        const saved = await saveMediaTranscript({
          assetId: target.asset.id,
          provider,
          text,
          words: allWords,
        });
        persisted = !!saved;
      } catch (err) {
        console.warn("persist media transcript failed", target.asset.id, err);
      }
    }

    const ranged = filterWordsInRange(
      allWords,
      target.startMs,
      target.endMs,
    );
    const data = wordsResultPayload({
      mediaId: target.asset.id,
      startMs: target.startMs,
      endMs: target.endMs,
      words: ranged,
      provider,
      cached: false,
      persisted,
      clipId: target.clipId,
      clipStartMs: target.clipStartMs,
      clipInMs: target.clipInMs,
    });
    cacheSet(cacheKey, data);
    return {
      ok: true,
      summary: `${ranged.length} word timestamp(s) via ${provider}${persisted ? " (saved)" : ""}`,
      data,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "analyze failed";
    return {
      ok: false,
      summary: `audio_analyze failed: ${message}`,
      data: { error: "analyze_failed", message },
    };
  }
}
