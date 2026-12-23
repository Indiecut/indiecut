import { effectiveAudioMix } from "../../audio/audioMix";
import { timelineDurationMs } from "../../engine/time";
import type { Clip, Track } from "../../project/types";
import { getEditorStore } from "../../store/editorStore";
import { planExportAudio } from "../../export/exportAudio";
import type { ToolResult } from "./types";

type MixClip = {
  clipId: string;
  trackId: string;
  mediaId?: string;
  startMs: number;
  durationMs: number;
  endMs: number;
  volumeDb: number;
  fadeInMs: number;
  fadeOutMs: number;
};

function collectMixClips(tracks: Track[]): MixClip[] {
  const out: MixClip[] = [];
  for (const track of tracks) {
    if (track.muted || track.hidden) continue;
    for (const clip of track.clips) {
      if (clip.kind !== "audio" && clip.kind !== "video") continue;
      if (clip.muteAudio) continue;
      const mix = effectiveAudioMix(clip);
      out.push({
        clipId: clip.id,
        trackId: track.id,
        mediaId: clip.mediaId,
        startMs: clip.startMs,
        durationMs: clip.durationMs,
        endMs: clip.startMs + clip.durationMs,
        volumeDb: mix.volumeDb,
        fadeInMs: mix.fadeInMs,
        fadeOutMs: mix.fadeOutMs,
      });
    }
  }
  return out.sort((a, b) => a.startMs - b.startMs);
}

function overlaps(clips: MixClip[]): Array<{
  a: string;
  b: string;
  trackId: string;
  overlapMs: number;
}> {
  const hits: Array<{ a: string; b: string; trackId: string; overlapMs: number }> =
    [];
  const byTrack = new Map<string, MixClip[]>();
  for (const clip of clips) {
    const list = byTrack.get(clip.trackId) ?? [];
    list.push(clip);
    byTrack.set(clip.trackId, list);
  }
  for (const [trackId, list] of byTrack) {
    const sorted = [...list].sort((a, b) => a.startMs - b.startMs);
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const a = sorted[i]!;
        const b = sorted[j]!;
        if (b.startMs >= a.endMs) break;
        hits.push({
          a: a.clipId,
          b: b.clipId,
          trackId,
          overlapMs: Math.min(a.endMs, b.endMs) - b.startMs,
        });
      }
    }
  }
  return hits;
}

function peakBuckets(
  pcm: Float32Array,
  channels: number,
  sampleRate: number,
  startMs: number,
  endMs: number,
  buckets: number,
): Array<{ tMs: number; peak: number; rms: number }> {
  const start = Math.max(0, Math.floor((startMs / 1000) * sampleRate));
  const end = Math.min(
    Math.floor(pcm.length / channels),
    Math.ceil((endMs / 1000) * sampleRate),
  );
  const span = Math.max(1, end - start);
  const size = Math.max(1, Math.ceil(span / buckets));
  const out: Array<{ tMs: number; peak: number; rms: number }> = [];
  for (let i = 0; i < buckets; i++) {
    const from = start + i * size;
    const to = Math.min(end, from + size);
    if (from >= end) break;
    let peak = 0;
    let sumSq = 0;
    let n = 0;
    for (let s = from; s < to; s++) {
      let mono = 0;
      for (let c = 0; c < channels; c++) {
        mono += pcm[s * channels + c] ?? 0;
      }
      mono /= channels;
      const a = Math.abs(mono);
      if (a > peak) peak = a;
      sumSq += mono * mono;
      n += 1;
    }
    out.push({
      tMs: Math.round((from / sampleRate) * 1000),
      peak: Number(peak.toFixed(4)),
      rms: Number(Math.sqrt(sumSq / Math.max(1, n)).toFixed(4)),
    });
  }
  return out;
}

export async function executeInspectAudioMix(
  input: Record<string, unknown>,
): Promise<ToolResult> {
  const project = getEditorStore().project;
  const durationMs = timelineDurationMs(project.tracks);
  const startMs =
    typeof input.startMs === "number" && Number.isFinite(input.startMs)
      ? Math.max(0, input.startMs)
      : 0;
  const endMs =
    typeof input.endMs === "number" && Number.isFinite(input.endMs)
      ? Math.max(startMs, input.endMs)
      : durationMs;
  const clips = collectMixClips(project.tracks).filter(
    (c) => c.endMs > startMs && c.startMs < endMs,
  );
  const pictureEndMs = durationMs;
  const audioEndMs = clips.reduce((m, c) => Math.max(m, c.endMs), 0);
  const payload: Record<string, unknown> = {
    kind: "audioMix",
    startMs,
    endMs,
    durationMs,
    audioEndMs,
    pictureEndMs,
    clipCount: clips.length,
    clips,
    overlaps: overlaps(clips),
    extendsPastPicture: audioEndMs > pictureEndMs + 1,
  };

  try {
    const plan = await planExportAudio(project, { forceRemix: true });
    if (plan.mode === "remix") {
      payload.peaks = peakBuckets(
        plan.pcm,
        plan.numberOfChannels,
        plan.sampleRate,
        startMs,
        endMs,
        24,
      );
      payload.sampleRate = plan.sampleRate;
    } else {
      payload.peaks = [];
      payload.mixMode = plan.mode;
    }
  } catch (err) {
    payload.peaksError =
      err instanceof Error ? err.message : "mix decode unavailable";
  }

  return {
    ok: true,
    summary: `Audio mix ${clips.length} clip(s), ${overlaps(clips).length} overlap(s)`,
    data: payload,
  };
}

export function clipHasAudio(clip: Clip): boolean {
  return clip.kind === "audio" || clip.kind === "video";
}
