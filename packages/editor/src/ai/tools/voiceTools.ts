import {
  wordsToSequenceAbsolute,
  type MediaTranscriptWord,
} from "../../media/mediaTranscript";
import {
  generateSpeech,
  normalizeVoiceSettings,
  type ElevenLabsVoiceSettings,
} from "../providers/elevenlabs";
import { voiceSettingsForEmotion } from "./voiceEmotion";
import { getAiSecretsCached } from "../secrets/aiSecrets";
import { executeAudioAnalyze } from "./audioAnalyze";
import { importGeneratedAudioOntoTracks } from "./importGeneratedAudio";
import type { MutationBatch } from "./mutationBatch";
import type { ToolResult } from "./types";

function resolveVoiceSettings(
  input: Record<string, unknown>,
): ElevenLabsVoiceSettings {
  const emotion =
    typeof input.emotion === "string" ? input.emotion.trim() : "";
  const fromEmotion = voiceSettingsForEmotion(emotion || null);

  const raw =
    input.voiceSettings && typeof input.voiceSettings === "object"
      ? (input.voiceSettings as Record<string, unknown>)
      : null;

  const pick = (key: keyof ElevenLabsVoiceSettings, fallback: number) => {
    if (typeof input[key] === "number" && Number.isFinite(input[key])) {
      return input[key] as number;
    }
    if (raw && typeof raw[key] === "number" && Number.isFinite(raw[key])) {
      return raw[key] as number;
    }
    return fallback;
  };

  return normalizeVoiceSettings({
    stability: pick("stability", fromEmotion.stability),
    similarity_boost: pick("similarity_boost", fromEmotion.similarity_boost),
    style: pick("style", fromEmotion.style),
    use_speaker_boost:
      typeof input.use_speaker_boost === "boolean"
        ? input.use_speaker_boost
        : typeof raw?.use_speaker_boost === "boolean"
          ? raw.use_speaker_boost
          : fromEmotion.use_speaker_boost,
  });
}

function parseTiming(input: Record<string, unknown>): {
  startMs?: number;
  exactStart: boolean;
} {
  const exactStart =
    typeof input.startMs === "number" && Number.isFinite(input.startMs);
  return {
    startMs: exactStart ? (input.startMs as number) : undefined,
    exactStart,
  };
}

async function alignGeneratedVoiceWords(args: {
  mediaId: string;
  clipStartMs: number;
  clipInMs: number;
  signal?: AbortSignal;
}): Promise<{
  words: MediaTranscriptWord[];
  mediaWords: MediaTranscriptWord[];
  provider?: string;
  alignError?: string;
}> {
  try {
    const result = await executeAudioAnalyze(
      { mode: "words", mediaId: args.mediaId },
      args.signal,
    );
    if (!result.ok) {
      const data = (result.data ?? {}) as Record<string, unknown>;
      return {
        words: [],
        mediaWords: [],
        alignError:
          typeof data.message === "string" ? data.message : result.summary,
      };
    }
    const data = (result.data ?? {}) as Record<string, unknown>;
    const mediaWords = Array.isArray(data.words)
      ? (data.words as MediaTranscriptWord[])
      : [];
    const provider =
      typeof data.provider === "string" ? data.provider : undefined;
    const words = wordsToSequenceAbsolute(mediaWords, {
      startMs: args.clipStartMs,
      inMs: args.clipInMs,
    });
    return { words, mediaWords, provider };
  } catch (err) {
    return {
      words: [],
      mediaWords: [],
      alignError: err instanceof Error ? err.message : "align failed",
    };
  }
}

export async function executeVoiceGenerate(
  input: Record<string, unknown>,
  batch: MutationBatch,
  signal?: AbortSignal,
): Promise<ToolResult> {
  const secrets = getAiSecretsCached();
  const apiKey = secrets.elevenLabsKey;
  const defaultVoiceId = secrets.elevenLabsVoiceId;
  if (!apiKey || !defaultVoiceId) {
    return {
      ok: false,
      summary:
        "ElevenLabs is not configured — add API key and Voice ID in Settings → AI",
      data: { error: "elevenlabs_not_configured" },
    };
  }

  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (!text) {
    return {
      ok: false,
      summary: "text is required for skill voice.generate",
      data: { error: "missing_text" },
    };
  }

  const voiceId =
    typeof input.voiceId === "string" && input.voiceId.trim()
      ? input.voiceId.trim()
      : defaultVoiceId;

  const timing = parseTiming(input);
  const alignWords = input.alignWords !== false;
  const voiceSettings = resolveVoiceSettings(input);
  const emotion =
    typeof input.emotion === "string" ? input.emotion.trim() : undefined;

  try {
    const generated = await generateSpeech({
      apiKey,
      voiceId,
      text,
      voiceSettings,
      signal,
    });
    const short = text.length > 48 ? `${text.slice(0, 45)}…` : text;
    const imported = await importGeneratedAudioOntoTracks({
      bytes: generated.bytes,
      mimeType: generated.mimeType,
      name: `AI VO: ${short}`,
      tracks: batch.tracks,
      startMs: timing.startMs,
      exactStart: timing.exactStart,
      targetTrackId:
        typeof input.trackId === "string" ? input.trackId : undefined,
    });

    let words: MediaTranscriptWord[] = [];
    let mediaWords: MediaTranscriptWord[] = [];
    let provider: string | undefined;
    let alignError: string | undefined;
    if (alignWords) {
      const aligned = await alignGeneratedVoiceWords({
        mediaId: imported.assetId,
        clipStartMs: imported.placed.clip.startMs,
        clipInMs: imported.placed.clip.inMs,
        signal,
      });
      words = aligned.words;
      mediaWords = aligned.mediaWords;
      provider = aligned.provider;
      alignError = aligned.alignError;
    }

    const moodHint = emotion ? ` (${emotion})` : "";
    const summary =
      words.length > 0
        ? `Generated voiceover${moodHint} with ${words.length} word timestamp(s)`
        : alignWords && alignError
          ? `Generated voiceover${moodHint} (word align failed: ${alignError})`
          : `Generated voiceover${moodHint} at playhead`;
    batch.tracks = imported.placed.tracks;
    batch.labels.push(summary);
    batch.dirty = true;

    return {
      ok: true,
      summary,
      data: {
        ok: true,
        clipId: imported.placed.clip.id,
        trackId: imported.placed.trackId,
        mediaId: imported.assetId,
        startMs: imported.placed.clip.startMs,
        durationMs: imported.placed.clip.durationMs,
        emotion: emotion || undefined,
        voiceSettings,
        /** Sequence-absolute word timings for timeline edits. */
        words,
        /** Media-local word timings (same as audio_analyze / saved transcript). */
        mediaWords,
        provider,
        alignError,
        transcriptPersisted: mediaWords.length > 0,
      },
      mutated: true,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "generate failed";
    return {
      ok: false,
      summary: `Voice generate failed: ${message}`,
      data: { error: "voice_generate_failed", skill: "voice.generate", message },
    };
  }
}
