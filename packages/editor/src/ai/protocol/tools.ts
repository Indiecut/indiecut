import type { AnthropicTool } from "../providers/anthropic";
import {
  buildCapabilityIndex,
  describeCapability,
} from "../catalog/buildCatalog";
import type { CatalogBuildOpts } from "../catalog/types";
import "../catalog/domains";
import { executeDocumentPatch } from "./documentPatch";
import { executeInspect } from "./inspect";
import { executeSkillRun } from "./skillRun";
import { executeStageCapture } from "./stageCapture";
import { executeTimelineEdit } from "./timelineEdit";
import { executeAudioAnalyze } from "../tools/audioAnalyze";
import type { RegisteredTool, ToolResult } from "../tools/types";

const AUDIO_ANALYZE_SCHEMA = {
  type: "object",
  properties: {
    mode: {
      type: "string",
      enum: ["silence", "loudness", "beats", "words"],
      description:
        "silence ranges | loudness (approx LUFS/peak) | beats/onsets | word-level STT (persisted on media until audio changes)",
    },
    mediaId: { type: "string" },
    clipId: { type: "string" },
    startMs: { type: "number" },
    endMs: { type: "number" },
    force: {
      type: "boolean",
      description:
        "For mode=words: re-run STT and overwrite the saved transcript (default false)",
    },
  },
  required: ["mode"],
  additionalProperties: false,
};

const LIST_SCHEMA = {
  type: "object",
  properties: {
    query: { type: "string", description: "Optional search string" },
    domain: { type: "string", description: "Filter by domain id" },
    skill: { type: "string", description: "Filter by skill id" },
  },
  additionalProperties: false,
};

const DESCRIBE_SCHEMA = {
  type: "object",
  properties: {
    id: {
      type: "string",
      description: "Capability id from capabilities_list",
    },
  },
  required: ["id"],
  additionalProperties: false,
};

const INSPECT_SCHEMA = {
  type: "object",
  properties: {
    kind: {
      type: "string",
      enum: [
        "selection",
        "clip",
        "project",
        "playhead",
        "skim",
        "track",
        "stickers",
        "transitions",
        "filters",
        "effects",
        "media",
      ],
    },
    clipId: { type: "string" },
    trackId: { type: "string" },
    centerMs: { type: "number" },
    windowMs: { type: "number" },
    cueOffset: {
      type: "number",
      description: "For caption clips: cue list pagination offset",
    },
    cueLimit: {
      type: "number",
      description: "For caption clips: max cues to return (default 40)",
    },
  },
  additionalProperties: false,
};

const DOCUMENT_PATCH_SCHEMA = {
  type: "object",
  properties: {
    ops: {
      type: "array",
      items: {
        type: "object",
        properties: {
          op: {
            type: "string",
            enum: [
              "set",
              "unset",
              "keyframe.set",
              "keyframe.clear",
              "keyframe.clearAll",
            ],
          },
          target: {
            type: "string",
            enum: ["clip", "project", "session", "track"],
          },
          clipId: { type: "string" },
          trackId: { type: "string" },
          path: { type: "string" },
          animPath: { type: "string" },
          value: {},
          timeOffsetMs: { type: "number" },
          easing: { type: "string" },
        },
        required: ["op"],
      },
    },
    opsJson: {
      type: "string",
      description:
        "Same as ops, as a JSON array string (e.g. a file's contents). Use for large batches. Pass ops or opsJson, not both.",
    },
  },
  additionalProperties: false,
};

const TIMELINE_EDIT_SCHEMA = {
  type: "object",
  properties: {
    action: {
      type: "string",
      enum: [
        "move",
        "trim",
        "split",
        "delete",
        "insertText",
        "insertSticker",
        "insertMedia",
        "insertCanvas",
        "duplicateClip",
        "addTrack",
        "reorderTrack",
        "deleteTrack",
      ],
    },
    ops: {
      type: "array",
      description:
        "Batch: ordered list of { action, ...fields } applied sequentially in one Undo. If any op fails, the whole batch is rolled back. When ops is present, top-level action is ignored.",
      items: { type: "object" },
    },
    opsJson: {
      type: "string",
      description:
        "Same as ops, as a JSON array string (e.g. a file's contents). Use for large batches. Pass ops or opsJson, not both.",
    },
    collision: {
      type: "string",
      enum: ["spill", "ripple", "none"],
      description:
        "move overlap policy (default spill = open a new lane; ripple = push later clips; none = fail with collision_would_spill). Top-level value applies to all ops.",
    },
    snap: {
      type: "boolean",
      description:
        "Magnet snapping to clip edges/playhead (default false). Top-level value applies to all ops.",
    },
    loopCount: {
      type: "integer",
      minimum: 1,
      description:
        "insertMedia: place N back-to-back copies (max 64). Not with startMsList.",
    },
    startMsList: {
      type: "array",
      items: { type: "number" },
      maxItems: 500,
      description:
        "insertMedia: place one copy at each exact start time (ms, max 500) in one call. Not with startMs/loopCount.",
    },
    volumeDb: {
      type: "number",
      description:
        "insertMedia: clip gain in dB for every placed copy (0 = unity). Audio/video only.",
    },
    returnClipIds: {
      type: "boolean",
      description:
        "insertMedia: include every clipId when placing several copies (default false: count + first/last clipId).",
    },
    force: {
      type: "boolean",
      description:
        "deleteTrack: also delete the track's clips (otherwise non-empty tracks fail with track_not_empty)",
    },
    clipId: { type: "string" },
    clipIds: { type: "array", items: { type: "string" } },
    startMs: { type: "number" },
    durationMs: { type: "number" },
    inMs: { type: "number" },
    outMs: { type: "number" },
    atMs: { type: "number" },
    trackId: { type: "string" },
    content: { type: "string" },
    runs: {
      type: "array",
      items: {
        type: "object",
        properties: {
          text: { type: "string" },
          style: { type: "object" },
        },
        required: ["text"],
      },
      description:
        "Rich text spans for insertText: { text, style? } with per-span font/color/gradient/highlight/stroke",
    },
    stickerId: {
      type: "string",
      description:
        "Kinetic sticker id, or shape / shape:<preset> for vector shapes",
    },
    stickerStyle: {
      type: "object",
      description:
        "Optional style; for shape stickers: shapePreset, points, fill, stroke, strokeWidth",
    },
    mediaId: { type: "string" },
    preset: { type: "string" },
    presetId: {
      type: "string",
      description:
        "insertCanvas: seeded preset id (tactical_hud | kinetic_lower_third | spectrum_halo | vhs_camcorder)",
    },
    code: {
      type: "string",
      description:
        "insertCanvas: Canvas2D function body (ctx,w,h,t,dur,p,utils) when not using presetId",
    },
    name: {
      type: "string",
      description: "insertCanvas: display name when providing code",
    },
    category: {
      type: "string",
      description: "insertCanvas: category label when providing code",
    },
    params: {
      type: "object",
      description:
        "insertCanvas: { text, color, speed, intensity, scale } when providing code",
    },
    blendMode: {
      type: "string",
      description: "insertCanvas: normal | screen | overlay",
    },
    fontFamily: { type: "string" },
    fontSize: { type: "number" },
    fontWeight: {},
    color: { type: "string" },
    gradient: { type: ["string", "null"] },
    align: { type: "string", enum: ["left", "center", "right"] },
    strokeColor: { type: "string" },
    strokeWidth: { type: "number" },
    shadowColor: { type: "string" },
    shadowBlur: { type: "number" },
    letterSpacing: { type: "number" },
    lineHeight: { type: "number" },
    trackType: { type: "string" },
    index: { type: "number" },
    transform: { type: "object" },
  },
  // Anthropic rejects top-level anyOf/oneOf/allOf on tool input_schema.
  // Require action|ops in executeTimelineEdit instead (unknown/missing → error).
  additionalProperties: true,
};

const STAGE_CAPTURE_SCHEMA = {
  type: "object",
  properties: {
    mode: { type: "string", enum: ["composite", "media"] },
    clipId: { type: "string" },
    maxWidth: {
      type: "number",
      description:
        "Long-edge px. Default 640, max 1024. Prefer omit — host uses a cheap plate.",
    },
    quality: {
      type: "number",
      description: "JPEG quality 0.1–1. Default 0.65. Prefer omit.",
    },
  },
  additionalProperties: false,
};

const SKILL_RUN_SCHEMA = {
  type: "object",
  properties: {
    skill: {
      type: "string",
      description:
        "Skill id e.g. image.generate, image.editFrame, voice.generate, sfx.generate, captions.auto",
    },
    input: { type: "object" },
    prompt: { type: "string" },
    text: { type: "string" },
    startMs: { type: "number" },
    durationMs: { type: "number" },
    voiceId: {
      type: "string",
      description:
        "Optional ElevenLabs voice id for voice.generate; omit to use Settings → AI default",
    },
    asSticker: {
      type: "boolean",
      description:
        "For image.generate: true = cutout sticker / transparent graphic / overlay infographic (green-screen + remove-bg). Bundled kinetic/shape stickers use timeline_edit insertSticker instead.",
    },
    trackId: { type: "string" },
    source: { type: "string" },
    clipId: { type: "string" },
    language: { type: "string" },
  },
  required: ["skill"],
  additionalProperties: true,
};

let catalogOpts: CatalogBuildOpts = {};

export function setProtocolCatalogOpts(opts: CatalogBuildOpts): void {
  catalogOpts = opts;
}

function buildProtocolTools(): RegisteredTool[] {
  return [
    {
      name: "capabilities_list",
      description:
        "FIRST STEP for edits after inspect: list editable capabilities (compact index). Filter by query, domain, or skill. Then call capability_describe on an id before patching.",
      input_schema: LIST_SCHEMA,
      mutates: false,
      handler: (input) => {
        let rows = buildCapabilityIndex(catalogOpts);
        const query =
          typeof input.query === "string" ? input.query.toLowerCase() : "";
        const domain =
          typeof input.domain === "string" ? input.domain : undefined;
        const skill = typeof input.skill === "string" ? input.skill : undefined;
        if (domain) rows = rows.filter((r) => r.domain === domain);
        if (skill) rows = rows.filter((r) => r.skill === skill);
        if (query) {
          rows = rows.filter(
            (r) =>
              r.id.toLowerCase().includes(query) ||
              r.title.toLowerCase().includes(query) ||
              r.summary.toLowerCase().includes(query),
          );
        }
        return {
          ok: true,
          summary: `${rows.length} capabilities`,
          data: { capabilities: rows },
        } satisfies ToolResult;
      },
    },
    {
      name: "capability_describe",
      description:
        "REQUIRED before document_patch/timeline_edit for unfamiliar features: full contract for one capability id (JSON Schema, constraints, examples, recipe). Use an id from capabilities_list.",
      input_schema: DESCRIBE_SCHEMA,
      mutates: false,
      handler: async (input) => {
        const id = typeof input.id === "string" ? input.id : "";
        if (!id) {
          return {
            ok: false,
            summary: "id is required",
            data: { error: "missing_id" },
          };
        }
        const desc = await describeCapability(id);
        if (!desc) {
          return {
            ok: false,
            summary: `Unknown capability: ${id}`,
            data: { error: "unknown_capability", id },
          };
        }
        return {
          ok: true,
          summary: `Described ${id}`,
          data: desc,
        };
      },
    },
    {
      name: "inspect",
      description:
        "START HERE: read live editor state (selection, project, skim, track, clip, playhead, stickers, transitions, filters, effects, media). Project includes canvasWidth/Height/safeZone/coordSpace. Clip includes keyframes, audio/adjust/FX, caption cues. Times are milliseconds.",
      input_schema: INSPECT_SCHEMA,
      mutates: false,
      handler: (input) => executeInspect(input),
    },
    {
      name: "audio_analyze",
      description:
        "READ audio for editing: silence ranges, loudness, beat/onset markers, or word-level timestamps (STT via ElevenLabs when configured). mode=words persists a transcript on the media asset and reuses it until the audio changes; pass force:true to refresh. Pass mediaId or clipId. Optional startMs/endMs. With clipId, also returns sequenceWords (timeline-absolute).",
      input_schema: AUDIO_ANALYZE_SCHEMA,
      mutates: false,
      handler: (input, ctx) => executeAudioAnalyze(input, ctx.signal),
    },
    {
      name: "document_patch",
      description:
        "Apply property/style/keyframe ops (set/unset/keyframe.*) on clip, project, session, or track. Pass ops:[...] or opsJson (JSON string, for large batches). Prefer capability_describe first. One call = one Undo. Not for split/move/delete — use timeline_edit.",
      input_schema: DOCUMENT_PATCH_SCHEMA,
      mutates: true,
      handler: (input, ctx) => executeDocumentPatch(input, ctx.batch),
    },
    {
      name: "timeline_edit",
      description:
        "Structural timeline ops via action=: move, trim, split, delete, duplicateClip, insertText, insertSticker, insertMedia (audio/video/image; loopCount or startMsList for many copies; volumeDb), insertCanvas (presetId|code), addTrack, reorderTrack, deleteTrack. Pass ops:[{action,...}] or opsJson (JSON string, for large batches) (+ collision, snap) to batch several edits in one Undo. Times in ms.",
      input_schema: TIMELINE_EDIT_SCHEMA,
      mutates: true,
      handler: (input, ctx) => executeTimelineEdit(input, ctx.batch),
    },
    {
      name: "stage_capture",
      description:
        "Capture the CURRENT playhead as a cheap JPEG (composite or media plate). Does not seek — for a specific time use capture_frame; for a range use capture_storyboard.",
      input_schema: STAGE_CAPTURE_SCHEMA,
      mutates: false,
      handler: (input, ctx) => executeStageCapture(input, ctx.signal),
    },
    {
      name: "skill_run",
      description:
        "Run a gated generation skill when configured in IndieCut Settings → AI: image.generate (asSticker:true for cutouts/AI stickers/infographics), image.editFrame, voice.generate, sfx.generate, captions.auto, canvas.generate, canvas.remix. Bundled kinetic/shape stickers stay timeline_edit insertSticker. Check capabilities_list domain/skill first.",
      input_schema: SKILL_RUN_SCHEMA,
      mutates: true,
      handler: (input, ctx) => executeSkillRun(input, ctx.batch, ctx.signal),
    },
  ];
}

export function getRegisteredTools(
  opts: CatalogBuildOpts = {},
): RegisteredTool[] {
  setProtocolCatalogOpts(opts);
  return buildProtocolTools();
}

export function getAnthropicTools(opts: CatalogBuildOpts = {}): AnthropicTool[] {
  return getRegisteredTools(opts).map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.input_schema,
  }));
}

export function findTool(name: string): RegisteredTool | undefined {
  return buildProtocolTools().find((t) => t.name === name);
}

export type { RegisteredTool, ToolResult };
