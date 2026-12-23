import {
  getAiSecretsCached,
  getChatModelId,
  hasAnthropicKey,
} from "../secrets/aiSecrets";
import { streamMessage } from "../providers/anthropic";
import { canvasAssetFromParams } from "../../canvas/canvasLibrary";
import { placeCanvasOnTracks } from "../../media/addCanvasToTimeline";
import type { CanvasClipParams, Clip } from "../../project/types";
import { findClip, getEditorStore } from "../../store/editorStore";
import { validateCanvasCode } from "../../canvas/canvasRasterClient";
import { defaultCanvasParams } from "../../canvas/compileCanvasCode";
import {
  applyCanvasBlockPatch,
  canvasBlockManifest,
  ensureBlockedCanvasCode,
  inspectCanvasBlock,
} from "../../canvas/canvasBlocks";
import { markBatchDirty, type MutationBatch } from "./mutationBatch";
import type { ToolResult } from "./types";

/**
 * Delimited response avoids embedding large JS inside JSON strings (common remix failure).
 * <<<META>>>{...json without code...}<<<CODE>>>...raw body...<<<END>>>
 */
const SYSTEM_INSTRUCTION = `You are a Motion Graphics Engineer building deterministic HTML5 Canvas 2D video overlays for IndieCut.

Return EXACTLY this wire format (no markdown fences, no extra commentary):
<<<META>>>
{"name":"...","category":"...","description":"...","blendMode":"normal|screen|overlay","defaultColor":"#rrggbb","defaultText":"..."}
<<<CODE>>>
<code body only>
<<<END>>>

META is JSON WITHOUT a "code" field. CODE is the raw JavaScript function BODY only (not JSON-escaped).

CRITICAL RULES FOR CODE:
1. BODY ONLY of: function(ctx, w, h, t, dur, p, utils) { ... }
2. NEVER fill the entire canvas with an opaque solid background — underlying video must show through.
3. Positions/sizes/fonts must be responsive to w and h.
4. Animations must be deterministic using t, utils.localT, utils.progress, utils.fade.
5. Respect params: p.text, p.color, p.speed, p.intensity, p.scale. For media plates also set p.mediaId or p.mediaIds (comma-separated) when using utils.getImage.
6. Available utils: clamp, lerp, easeOutCubic, easeInOutCubic, easeOutBack, rand(seed), noise(x,y), beat(t,bpm), hexToRgba(hex,a), roundRect(ctx,x,y,w,h,r), getImage(mediaId), font(family, weight, sizePx), strokeDraw(ctx, pathOrPoints, progress), block(id,deps,factory), run(order), localT, progress, fade.
7. utils.getImage(mediaId) returns a CanvasImageSource or null — always null-check before ctx.drawImage. Prefer getImage(p.mediaId) after setting params, or getImage("media_…") literals. Optional p.mediaAtMs for video still time.
8. Always ctx.save()/ctx.restore(). No Math.random, no fetch, no external URLs, no document/window.
9. Multiply globalAlpha by utils.fade for clip edge fades.
10. For remix: apply the user's change; keep unrelated drawing code intact.
11. STRUCTURE: emit a blocked program, not one flat body. Each feature is:
   /* @block id="layout" */
   utils.block("layout", [], () => ({ pad: w * 0.04, barY: h * 0.08 }));
   /* @endblock */
   Draw blocks return { draw() { ... } }. End with utils.run(["layout","particles","hud"]) in back-to-front order.
   Draw blocks ≤ 120 lines. Shared math/camera/prelude blocks (or any block with no draw()) ≤ 240 lines. Share layout through returned APIs, never by mutating another block's variables.
   Host provides utils.block / utils.run — do not paste a registry or IIFE.
12. For a block remix: return ONLY the replacement inner source for that one block in CODE (the utils.block(...) call). Do not resend other blocks.`;

type CanvasJson = {
  name?: string;
  category?: string;
  description?: string;
  blendMode?: string;
  defaultColor?: string;
  defaultText?: string;
  code?: string;
};

/** Exported for unit tests. */
export function parseDelimitedCanvasResponse(raw: string): CanvasJson {
  const text = raw.trim();
  const metaMatch = text.match(
    /<<<META>>>\s*([\s\S]*?)\s*<<<CODE>>>\s*([\s\S]*?)\s*<<<END>>>/i,
  );
  if (metaMatch) {
    const meta = JSON.parse(metaMatch[1]!.trim()) as CanvasJson;
    const code = metaMatch[2]!.trim();
    return { ...meta, code };
  }

  // Fallback: legacy single JSON object (create responses / older prompts).
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = (fenced?.[1] ?? text).trim();
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new Error("Claude returned no canvas META/CODE payload");
  }
  return JSON.parse(body.slice(start, end + 1)) as CanvasJson;
}

async function callClaudeCanvasJson(args: {
  apiKey: string;
  model: string;
  userPrompt: string;
  remixCode?: string;
  remixName?: string;
  blockRemix?: {
    blockId: string;
    blockCode: string;
    depSources: Array<{ id: string; source: string }>;
  };
  signal?: AbortSignal;
}): Promise<CanvasJson> {
  let userText = `Create a stunning dynamic video overlay canvas for: "${args.userPrompt}"

Split the program into isolated utils.block units (layout, background, particles, hud, type, …), each ≤ 120 lines, then utils.run([...]) in draw order.`;
  if (args.blockRemix) {
    const deps = args.blockRemix.depSources
      .map((d) => `DEP ${d.id}:\n${d.source}`)
      .join("\n\n");
    userText = `Remix ONE canvas block. User request: "${args.userPrompt}"

Existing name: ${args.remixName ?? "overlay"}
Block id: ${args.blockRemix.blockId}

Return ONLY this block's replacement inner source (the utils.block("${args.blockRemix.blockId}", ...) call). Do not include other blocks or utils.run.

Current block:
${args.blockRemix.blockCode}

${deps ? `Dependency APIs (read-only):\n${deps}` : "No dependencies."}`;
  } else if (args.remixCode) {
    userText = `Remix this existing video overlay. User request: "${args.userPrompt}"

Existing name: ${args.remixName ?? "overlay"}

Keep a blocked structure (utils.block + utils.run). Preserve unrelated blocks.

Existing CODE:
${args.remixCode}`;
  }

  const result = await streamMessage({
    apiKey: args.apiKey,
    model: args.model,
    system: SYSTEM_INSTRUCTION,
    messages: [{ role: "user", content: userText }],
    maxTokens: 8192,
    signal: args.signal,
  });
  if (!result.text.trim()) {
    throw new Error("Claude returned empty canvas response");
  }
  return parseDelimitedCanvasResponse(result.text);
}

function mapBlendMode(raw: string | undefined): Clip["blendMode"] {
  const v = (raw ?? "source-over").toLowerCase();
  if (v === "screen") return "screen";
  if (v === "overlay") return "overlay";
  if (v === "lighter" || v === "add") return "screen";
  return "normal";
}

async function synthesizeCanvasParams(
  prompt: string,
  remix?: {
    code: string;
    name?: string;
    blockId?: string;
  },
  signal?: AbortSignal,
): Promise<{ canvas: CanvasClipParams; blendMode: Clip["blendMode"] }> {
  if (!hasAnthropicKey()) {
    throw new Error("Anthropic is not configured");
  }
  const apiKey = getAiSecretsCached().anthropicKey?.trim() ?? "";
  const blockedExisting = remix?.code
    ? ensureBlockedCanvasCode(remix.code)
    : "";
  const blockView =
    remix?.blockId && blockedExisting
      ? inspectCanvasBlock(blockedExisting, remix.blockId)
      : null;
  if (remix?.blockId && blockView && !blockView.ok) {
    throw new Error(blockView.error);
  }
  const json = await callClaudeCanvasJson({
    apiKey,
    model: getChatModelId(),
    userPrompt: prompt,
    remixCode: remix?.blockId ? undefined : blockedExisting || remix?.code,
    remixName: remix?.name,
    blockRemix:
      remix?.blockId && blockView && blockView.ok
        ? {
            blockId: remix.blockId,
            blockCode: blockView.block.source,
            depSources: blockView.depBlocks,
          }
        : undefined,
    signal,
  });
  let code = typeof json.code === "string" ? json.code.trim() : "";
  if (!code) throw new Error("Claude returned empty code");

  if (remix?.blockId && blockedExisting) {
    const patched = applyCanvasBlockPatch(blockedExisting, {
      blockId: remix.blockId,
      code,
    });
    if (!patched.ok) throw new Error(patched.error);
    code = patched.code;
  } else {
    code = ensureBlockedCanvasCode(code);
  }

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
    const asset = canvasAssetFromParams({
      canvas,
      durationMs:
        typeof input.durationMs === "number" ? input.durationMs : 4000,
      blendMode,
    });
    store.upsertCanvasAsset(asset);
    const placed = placeCanvasOnTracks({
      tracks: batch.tracks,
      canvas,
      blendMode,
      canvasAssetId: asset.id,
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
        canvasAssetId: asset.id,
        name: canvas.name,
        category: canvas.category,
        canvas: canvasBlockManifest(canvas.code),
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
  const blockId =
    typeof input.blockId === "string" ? input.blockId.trim() : "";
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
        blockId: blockId || undefined,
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
    if (found.clip.canvasAssetId) {
      const store = getEditorStore();
      const existing = (store.project.canvasIndex ?? []).find(
        (a) => a.id === found.clip.canvasAssetId,
      );
      store.upsertCanvasAsset(
        canvasAssetFromParams({
          id: found.clip.canvasAssetId,
          canvas: nextClip.canvas!,
          durationMs: nextClip.durationMs,
          blendMode: nextClip.blendMode,
        }),
      );
      if (existing?.favorite) {
        store.patchCanvasAsset(found.clip.canvasAssetId, { favorite: true });
      }
    }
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
      data: {
        clipId,
        name: canvas.name,
        category: canvas.category,
        canvas: canvasBlockManifest(nextClip.canvas!.code),
      },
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
