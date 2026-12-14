import { runAutoCaptionJob } from "../captions/runAutoCaptionJob";
import type { SpeechLanguage } from "../captions/types";
import {
  hasAnthropicKey,
  hasElevenLabsSfx,
  hasElevenLabsVoice,
  hasGeminiKey,
} from "../secrets/aiSecrets";
import {
  executeImageEditFrame,
  executeImageGenerate,
  executeImageGenerateStickerPack,
} from "../tools/imageTools";
import {
  executeCanvasGenerate,
  executeCanvasRemix,
} from "../tools/canvasTools";
import { executeSfxGenerate } from "../tools/sfxTools";
import { executeVoiceGenerate } from "../tools/voiceTools";
import { readMediaNotes, writeMediaNotes } from "../../media/mediaNotes";
import { markBatchDirty, type MutationBatch } from "../tools/mutationBatch";
import type { ToolResult } from "../tools/types";

export async function executeSkillRun(
  input: Record<string, unknown>,
  batch: MutationBatch,
  signal?: AbortSignal,
): Promise<ToolResult> {
  const skill = typeof input.skill === "string" ? input.skill : "";
  const skillInput =
    input.input && typeof input.input === "object" && !Array.isArray(input.input)
      ? (input.input as Record<string, unknown>)
      : input;

  if (skill === "image.generate") {
    if (!hasGeminiKey()) {
      return {
        ok: false,
        summary:
          "Gemini is not configured — add a Gemini API key in Settings → AI",
        data: { error: "gemini_not_configured" },
      };
    }
    const result = await executeImageGenerate(skillInput, batch, signal);
    if (result.ok && result.data && typeof result.data === "object") {
      const mediaId = (result.data as { mediaId?: string }).mediaId;
      if (mediaId) batch.importedMediaIds.push(mediaId);
    }
    return result;
  }

  if (skill === "image.generateStickerPack") {
    if (!hasGeminiKey()) {
      return {
        ok: false,
        summary:
          "Gemini is not configured — add a Gemini API key in Settings → AI",
        data: { error: "gemini_not_configured" },
      };
    }
    const result = await executeImageGenerateStickerPack(
      skillInput,
      batch,
      signal,
    );
    if (result.ok && result.data && typeof result.data === "object") {
      const mediaIds = (result.data as { mediaIds?: unknown }).mediaIds;
      if (Array.isArray(mediaIds)) {
        for (const id of mediaIds) {
          if (typeof id === "string" && id) batch.importedMediaIds.push(id);
        }
      }
    }
    return result;
  }

  if (skill === "image.editFrame") {
    if (!hasGeminiKey()) {
      return {
        ok: false,
        summary:
          "Gemini is not configured — add a Gemini API key in Settings → AI",
        data: { error: "gemini_not_configured" },
      };
    }
    const result = await executeImageEditFrame(skillInput, batch, signal);
    if (result.ok && result.data && typeof result.data === "object") {
      const mediaId = (result.data as { mediaId?: string }).mediaId;
      if (mediaId) batch.importedMediaIds.push(mediaId);
    }
    return result;
  }

  if (skill === "voice.generate") {
    if (!hasElevenLabsVoice()) {
      return {
        ok: false,
        summary:
          "ElevenLabs is not configured — add API key and Voice ID in Settings → AI",
        data: { error: "elevenlabs_not_configured" },
      };
    }
    const result = await executeVoiceGenerate(skillInput, batch, signal);
    if (result.ok && result.data && typeof result.data === "object") {
      const mediaId = (result.data as { mediaId?: string }).mediaId;
      if (mediaId) batch.importedMediaIds.push(mediaId);
    }
    return result;
  }

  if (skill === "sfx.generate") {
    if (!hasElevenLabsSfx()) {
      return {
        ok: false,
        summary:
          "Sound effects unavailable — add an ElevenLabs API key and pass Test (SFX) in Settings → AI",
        data: { error: "elevenlabs_sfx_unavailable" },
      };
    }
    const result = await executeSfxGenerate(skillInput, batch, signal);
    if (result.ok && result.data && typeof result.data === "object") {
      const mediaId = (result.data as { mediaId?: string }).mediaId;
      if (mediaId) batch.importedMediaIds.push(mediaId);
    }
    return result;
  }

  if (skill === "canvas.generate") {
    if (!hasAnthropicKey()) {
      return {
        ok: false,
        summary:
          "Anthropic is not configured — add an Anthropic API key in Settings → AI",
        data: { error: "anthropic_not_configured" },
      };
    }
    return executeCanvasGenerate(skillInput, batch, signal);
  }

  if (skill === "canvas.remix") {
    if (!hasAnthropicKey()) {
      return {
        ok: false,
        summary:
          "Anthropic is not configured — add an Anthropic API key in Settings → AI",
        data: { error: "anthropic_not_configured" },
      };
    }
    return executeCanvasRemix(skillInput, batch, signal);
  }

  if (skill === "media.notes.read") {
    const mediaId =
      typeof skillInput.mediaId === "string" ? skillInput.mediaId : undefined;
    const result = readMediaNotes(mediaId);
    if (!result.ok) {
      return {
        ok: false,
        summary:
          result.error === "unknown_media"
            ? `Unknown media: ${result.mediaId}`
            : "Could not read media notes",
        data: result,
      };
    }
    return {
      ok: true,
      summary:
        result.items.length === 1
          ? `Notes for ${result.items[0]!.name}`
          : `${result.items.length} media item(s) with notes`,
      data: { items: result.items },
    };
  }

  if (skill === "media.notes.write") {
    const mediaId =
      typeof skillInput.mediaId === "string" ? skillInput.mediaId.trim() : "";
    const written = writeMediaNotes(mediaId, skillInput.notes);
    if (!written.ok) {
      return {
        ok: false,
        summary:
          written.error === "missing_mediaId"
            ? "mediaId is required"
            : written.error === "unknown_media"
              ? `Unknown media: ${written.mediaId}`
              : "Could not write media notes",
        data: written,
      };
    }
    markBatchDirty(
      batch,
      written.item.hasNotes
        ? `Set notes on ${written.item.name}`
        : `Cleared notes on ${written.item.name}`,
    );
    return {
      ok: true,
      summary: written.item.hasNotes
        ? `Set notes on ${written.item.name}`
        : `Cleared notes on ${written.item.name}`,
      data: written.item,
      mutated: true,
    };
  }

  if (skill === "captions.auto") {
    try {
      const language =
        typeof skillInput.language === "string"
          ? (skillInput.language as SpeechLanguage)
          : "auto";
      const providerRaw =
        typeof skillInput.provider === "string"
          ? skillInput.provider.trim()
          : "";
      const provider =
        providerRaw === "elevenlabs" || providerRaw === "whisper"
          ? providerRaw
          : undefined;
      const result = await runAutoCaptionJob({
        language,
        provider,
        signal,
      });
      // Captions job commits itself — refresh batch tracks from store.
      const { getEditorStore } = await import("../../store/editorStore");
      batch.tracks = structuredClone(getEditorStore().project.tracks);
      batch.labels.push(
        `Auto-captioned ${result.cueCount} cues on ${result.clipCount} clip(s)`,
      );
      batch.dirty = true;
      return {
        ok: true,
        summary: `Auto-captioned ${result.cueCount} cues`,
        data: { ok: true, ...result },
        mutated: true,
      };
    } catch (err) {
      return {
        ok: false,
        summary: err instanceof Error ? err.message : "Auto-caption failed",
        data: { error: "captions_auto_failed" },
      };
    }
  }

  return {
    ok: false,
    summary: `Unknown or unavailable skill: ${skill}. Call capabilities_list.`,
    data: { error: "unknown_skill", skill },
  };
}
