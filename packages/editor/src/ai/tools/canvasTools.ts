import { getAiSecretsCached, hasGeminiKey } from "../secrets/aiSecrets";
import { placeCanvasOnTracks } from "../../media/addCanvasToTimeline";
import type { CanvasClipParams, Clip } from "../../project/types";
import { findClip, getEditorStore } from "../../store/editorStore";
import { validateCanvasCode } from "../../canvas/canvasRasterClient";
import { defaultCanvasParams } from "../../canvas/compileCanvasCode";
import { markBatchDirty, type MutationBatch } from "./mutationBatch";
import type { ToolResult } from "./types";

const GEMINI_CANVAS_MODEL = "gemini-2.0-flash";

const SYSTEM_INSTRUCTION = `You are a Motion Graphics Engineer building deterministic HTML5 Canvas 2D video overlays for IndieCut.
Output a JSON object defining a real-time transparent overlay rendered by a JavaScript function body.

CRITICAL RULES FOR 'code':
1. 'code' is the BODY ONLY (no function wrapper) of:
   function(ctx, w, h, t, dur, p, utils) { ... }
2. NEVER fill the entire canvas with an opaque solid background — underlying video must show through.
3. Positions/sizes/fonts must be responsive to w and h.
4. Animations must be deterministic using t, utils.localT, utils.progress, utils.fade.
5. Respect params: p.text, p.color, p.speed, p.intensity, p.scale.
6. Available utils: clamp, lerp, easeOutCubic, easeInOutCubic, easeOutBack, rand(seed), noise(x,y), beat(t,bpm), hexToRgba(hex,a), roundRect(ctx,x,y,w,h,r), localT, progress, fade.
7. Always ctx.save()/ctx.restore(). No Math.random, no fetch, no external URLs, no document/window.
8. Multiply globalAlpha by utils.fade for clip edge fades.`;

type GeminiCanvasJson = {
  name?: string;
  category?: string;
  description?: string;
  blendMode?: string;
  defaultColor?: string;
  defaultText?: string;
  code?: string;
};

async function callGeminiCanvasJson(args: {
  apiKey: string;
  userPrompt: string;
  remixCode?: string;
  remixName?: string;
  signal?: AbortSignal;
}): Promise<GeminiCanvasJson> {
  const key = args.apiKey.trim();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_CANVAS_MODEL}:generateContent?key=${encodeURIComponent(key)}`;

  let userText = `Create a stunning dynamic video overlay canvas for: "${args.userPrompt}"`;
  if (args.remixCode) {
    userText = `Remix and upgrade this existing video overlay based on: "${args.userPrompt}"\n\nExisting name: ${args.remixName ?? "overlay"}\nExisting code:\n${args.remixCode}`;
  }

  const body = {
    contents: [{ parts: [{ text: userText }] }],
    systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          category: { type: "STRING" },
          description: { type: "STRING" },
          blendMode: { type: "STRING" },
          defaultColor: { type: "STRING" },
          defaultText: { type: "STRING" },
          code: { type: "STRING" },
        },
        required: ["name", "category", "code", "defaultColor", "defaultText"],
      },
    },
  };

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: args.signal,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Gemini ${res.status}: ${errText.slice(0, 160)}`);
  }
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    error?: { message?: string };
  };
  if (data.error?.message) throw new Error(data.error.message);
  const raw = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!raw) throw new Error("Gemini returned no canvas JSON");
  return JSON.parse(raw) as GeminiCanvasJson;
}

function mapBlendMode(
  raw: string | undefined,
): Clip["blendMode"] {
  const v = (raw ?? "source-over").toLowerCase();
  if (v === "screen") return "screen";
  if (v === "overlay") return "overlay";
  if (v === "lighter" || v === "add") return "screen";
  return "normal";
}

async function synthesizeCanvasParams(
  prompt: string,
  remix?: { code: string; name?: string },
  signal?: AbortSignal,
): Promise<{ canvas: CanvasClipParams; blendMode: Clip["blendMode"] }> {
  if (!hasGeminiKey()) {
    throw new Error("Gemini is not configured");
  }
  const apiKey = getAiSecretsCached().geminiKey?.trim() ?? "";
  const json = await callGeminiCanvasJson({
    apiKey,
    userPrompt: prompt,
    remixCode: remix?.code,
    remixName: remix?.name,
    signal,
  });
  const code = typeof json.code === "string" ? json.code.trim() : "";
  if (!code) throw new Error("Gemini returned empty code");

  const params = defaultCanvasParams({
    text: json.defaultText ?? "OVERLAY",
    color: json.defaultColor ?? "#22d3ee",
  });
  const validated = await validateCanvasCode(code, params);
  if (!validated.ok) {
    throw new Error(`Canvas code failed validation: ${validated.error}`);
  }

  return {
    blendMode: mapBlendMode(json.blendMode),
    canvas: {
      name: json.name ?? "AI Overlay",
      category: json.category ?? "VFX",
      code,
      params,
      runtimeError: null,
    },
  };
}

export async function executeCanvasGenerate(
  input: Record<string, unknown>,
  batch: MutationBatch,
  signal?: AbortSignal,
): Promise<ToolResult> {
  const prompt =
    typeof input.prompt === "string"
      ? input.prompt.trim()
      : typeof input.text === "string"
        ? input.text.trim()
        : "";
  if (!prompt) {
    return {
      ok: false,
      summary: "prompt is required",
      data: { error: "missing_prompt" },
    };
  }

  try {
    const { canvas, blendMode } = await synthesizeCanvasParams(
      prompt,
      undefined,
      signal,
    );
    const store = getEditorStore();
    const placed = placeCanvasOnTracks({
      tracks: batch.tracks,
      canvas,
      blendMode,
      targetTrackId:
        typeof input.trackId === "string" ? input.trackId : undefined,
      startMs:
        typeof input.startMs === "number" ? input.startMs : undefined,
      durationMs:
        typeof input.durationMs === "number" ? input.durationMs : 4000,
      exactStart: typeof input.startMs === "number",
      playheadMs: store.project.playheadMs,
      magnetEnabled: false,
      pxPerSec: store.timelinePxPerSec,
    });
    if (!placed) {
      return {
        ok: false,
        summary: "Could not place canvas overlay",
        data: { error: "place_failed" },
      };
    }
    batch.tracks = placed.tracks;
    markBatchDirty(batch, `Generated canvas ${canvas.name}`);
    return {
      ok: true,
      summary: `Generated canvas overlay “${canvas.name}”`,
      data: {
        clipId: placed.clip.id,
        trackId: placed.trackId,
        name: canvas.name,
        category: canvas.category,
      },
      mutated: true,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      summary: `canvas.generate failed: ${message}`,
      data: { error: "generate_failed", message },
    };
  }
}

export async function executeCanvasRemix(
  input: Record<string, unknown>,
  batch: MutationBatch,
  signal?: AbortSignal,
): Promise<ToolResult> {
  const prompt =
    typeof input.prompt === "string"
      ? input.prompt.trim()
      : typeof input.text === "string"
        ? input.text.trim()
        : "";
  if (!prompt) {
    return {
      ok: false,
      summary: "prompt is required",
      data: { error: "missing_prompt" },
    };
  }
  const clipId = typeof input.clipId === "string" ? input.clipId : "";
  if (!clipId) {
    return {
      ok: false,
      summary: "clipId is required for remix",
      data: { error: "missing_clipId" },
    };
  }
  const found = findClip(batch.tracks, clipId);
  if (!found || found.clip.kind !== "canvas" || !found.clip.canvas) {
    return {
      ok: false,
      summary: `Canvas clip not found: ${clipId}`,
      data: { error: "clip_not_found", clipId },
    };
  }

  try {
    const { canvas, blendMode } = await synthesizeCanvasParams(
      prompt,
      {
        code: found.clip.canvas.code,
        name: found.clip.canvas.name,
      },
      signal,
    );
    const nextClip: Clip = {
      ...found.clip,
      blendMode: blendMode ?? found.clip.blendMode,
      canvas: {
        ...canvas,
        params: {
          ...found.clip.canvas.params,
          ...canvas.params,
          text: canvas.params.text || found.clip.canvas.params.text,
          color: canvas.params.color || found.clip.canvas.params.color,
        },
      },
    };
    batch.tracks = batch.tracks.map((t) =>
      t.id !== found.track.id
        ? t
        : {
            ...t,
            clips: t.clips.map((c) => (c.id === clipId ? nextClip : c)),
          },
    );
    markBatchDirty(batch, `Remixed canvas ${canvas.name}`);
    return {
      ok: true,
      summary: `Remixed canvas overlay “${canvas.name}”`,
      data: { clipId, name: canvas.name, category: canvas.category },
      mutated: true,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      summary: `canvas.remix failed: ${message}`,
      data: { error: "remix_failed", message },
    };
  }
}
