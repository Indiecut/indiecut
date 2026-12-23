import type { AnthropicTool } from "../providers/anthropic";
import {
  buildCapabilityIndex,
  describeCapability,
} from "../catalog/buildCatalog";
import type { CatalogBuildOpts } from "../catalog/types";
import "../catalog/domains";
import { executeDocumentPatchAsync } from "./documentPatch";
import { executeImportMedia } from "./importMedia";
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
        "timeline",
        "tracks",
        "track",
        "audioMix",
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
    startMs: { type: "number" },
    endMs: { type: "number" },
    cueOffset: {
      type: "number",
      description: "For caption clips: cue list pagination offset",
    },
    cueLimit: {
      type: "number",
      description: "For caption clips: max cues to return (default 40)",
    },
    canvasBlock: {
      type: "string",
      description:
        "For canvas clips: return this block id plus dependency sources. Blocked programs omit full canvas.code unless includeCanvasCode is true.",
    },
    includeCanvasCode: {
      type: "boolean",
      description:
        "When true, include the full canvas.code even for blocked programs.",
    },
    threeBlock: {
      type: "string",
      description:
        "Three clips: return this block's source plus dependency block sources.",
    },
    includeThreeCode: {
      type: "boolean",
      description:
        "Three clips: force the full three.code string. Blocked programs omit full code by default.",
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
            enum: ["clip", "project", "session", "track", "media"],
          },
          clipId: { type: "string" },
          mediaId: {
            type: "string",
            description: "Required for target=media (media or canvas bin id)",
          },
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
        "Same as ops, as a JSON array string (e.g. a file's contents). Use for large batches. Pass ops, opsJson, or opsFile, not more than one.",
    },
    opsFile: {
      type: "string",
      description:
        "Path to a JSON file with an ops array, or { ops: [...] }. Relative paths resolve under the open project. Pass ops, opsJson, or opsFile.",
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
        "insertThree",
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
        "Same as ops, as a JSON array string (e.g. a file's contents). Use for large batches. Pass ops, opsJson, or opsFile, not more than one.",
    },
    opsFile: {
      type: "string",
      description:
        "Path to a JSON file with an ops array, or { ops: [...] }. Relative paths resolve under the open project. Pass ops, opsJson, or opsFile.",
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
        "Vector shape only: shape or shape:<preset> (circle|star|hexagon|…). Drawn stickers use skill_run image.generate asSticker or image.generateStickerPack.",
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
        "Canvas presets are not available. Generate overlays with skill_run canvas.generate.",
    },
    canvasAssetId: {
      type: "string",
      description:
        "insertCanvas: reuse a generated overlay from the media bin (inspect kind=media, kind=canvas)",
    },
    threeAssetId: {
      type: "string",
      description:
        "insertThree: reuse a Three.js program from the media bin (inspect kind=media, kind=three)",
    },
    background: {
      type: "string",
      description: "insertThree: transparent | studio",
    },
    code: {
      type: "string",
      description:
        "insertCanvas: Canvas2D function body (ctx,w,h,t,dur,p,utils). insertThree: blocked Three.js body (THREE,scene,camera,renderer,w,h,t,dur,p,utils). Prefer blocked utils.block/utils.run programs.",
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

const IMPORT_MEDIA_SCHEMA = {
  type: "object",
  properties: {
    path: {
      type: "string",
      description: "One local file path or file:// URL. Do not pass with paths.",
    },
    paths: {
      type: "array",
      items: { type: "string" },
      description: "Up to 16 local file paths. Do not pass with path.",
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
        "Skill id e.g. image.generate, image.generateStickerPack, image.editFrame, voice.generate, sfx.generate, captions.auto, canvas.generate, media.notes.read, media.notes.write, media.notes.complete, project.notes.read, project.notes.write, project.notes.complete",
    },
    input: { type: "object" },
    prompt: { type: "string" },
    text: { type: "string" },
    mediaId: {
      type: "string",
      description:
        "media.notes.read / media.notes.write / media.notes.complete: media or canvas bin id. Omit on read/complete to use the selected media item.",
    },
    status: {
      type: "string",
      description:
        "media.notes.read / project.notes.read: pending (default), completed, or all. Use pending to follow notes; completed only when finished tasks are needed.",
    },
    notes: {
      type: "string",
      description:
        "media.notes.write / project.notes.write: task list text. Host stores - [ ] / - [x] lines. Empty string clears notes.",
    },
    tasks: {
      type: "array",
      items: { type: "string" },
      description:
        "media.notes.complete / project.notes.complete: task texts to mark done. Omit with indexes to mark every open task done.",
    },
    indexes: {
      type: "array",
      items: { type: "number" },
      description:
        "media.notes.complete / project.notes.complete: 0-based task indexes to mark done.",
    },
    startMs: { type: "number" },
    durationMs: { type: "number" },
    voiceId: {
      type: "string",
      description:
        "Optional ElevenLabs voice id for voice.generate; omit to use Settings → AI default",
    },
    emotion: {
      type: "string",
      description:
        "voice.generate: happy|excited|surprised|sad|concerned|angry|serious|neutral|proud|playful. Maps to expressive voice_settings.",
    },
    voiceSettings: {
      type: "object",
      description:
        "voice.generate: ElevenLabs voice_settings. style 0.15–0.4 sounds alive; 0 is flat.",
      properties: {
        stability: { type: "number" },
        similarity_boost: { type: "number" },
        style: { type: "number" },
        use_speaker_boost: { type: "boolean" },
      },
    },
    asSticker: {
      type: "boolean",
      description:
        "For image.generate: true = cutout sticker / transparent graphic / overlay infographic (host bakes transparent PNG). All drawn stickers use this; timeline_edit insertSticker is vector shapes only.",
    },
    mode: {
      type: "string",
      description:
        'For image.generateStickerPack: "icons" (2–9 small props) or "variants" (2–3 expressions/poses of one subject).',
    },
    items: {
      type: "array",
      items: { type: "string" },
      description:
        "For image.generateStickerPack: short labels for each sticker (2–9 icons, or 2–3 variants).",
    },
    style: {
      type: "string",
      description:
        "Optional shared look for image.generateStickerPack icons mode.",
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
        "START HERE: read live editor state. kind=timeline returns every track/clip id, startMs, durationMs, in/out, and audio fades with no keyframes. kind=audioMix returns overlaps, fades, and mix peaks. kind=clip includes keyframes, audio/adjust/FX, canvas.blocks, three.blocks. Project includes canvasWidth/Height/safeZone/coordSpace plus open project tasks and doneCount. Times are milliseconds.",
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
      name: "import_media",
      description:
        "Import local image, video, audio, or glb/gltf files into the project media library. Pass path or paths (max 16). Absolute, project-relative, and file:// URLs work. Returns mediaId(s). Does not place clips — use timeline_edit insertMedia after import. Load glb/gltf in a three program with utils.getModel(mediaId). Download http(s) URLs to a local file first.",
      input_schema: IMPORT_MEDIA_SCHEMA,
      mutates: true,
      handler: (input, ctx) => executeImportMedia(input, ctx.batch, ctx.signal),
    },
    {
      name: "document_patch",
      description:
        "Apply property/style/keyframe ops (set/unset/keyframe.*) on clip, project, session, track, or media. Canvas: canvas.params.*, canvas.block.<id> { code, expectedHash }, canvas.blockOrder. Three: three.code, three.block.<id>, three.blockOrder, three.params.*. Media notes: target=media, mediaId, path=notes. Project tasks: target=project, path=notes. Pass ops, opsJson, or opsFile. Prefer capability_describe first. One call = one Undo. Not for split/move/delete — use timeline_edit.",
      input_schema: DOCUMENT_PATCH_SCHEMA,
      mutates: true,
      handler: (input, ctx) => executeDocumentPatchAsync(input, ctx.batch),
    },
    {
      name: "timeline_edit",
      description:
        "Structural timeline ops via action=: move, trim, split, delete, duplicateClip, insertText, insertSticker, insertMedia (audio/video/image; loopCount or startMsList for many copies; volumeDb), insertCanvas (canvasAssetId|code; prefer canvas.generate), insertThree (threeAssetId|code), addTrack, reorderTrack, deleteTrack. Pass ops:[{action,...}], opsJson, or opsFile (+ collision, snap) to batch several edits in one Undo. Times in ms.",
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
        "Run a skill: image.generate (asSticker:true → host bakes transparent PNG stickers/infographics), image.generateStickerPack (items[] → split + bake transparent PNGs into media; place later with insertMedia), image.editFrame, voice.generate (pass emotion or voiceSettings.style — omitting style sounds flat), sfx.generate, captions.auto, canvas.generate, canvas.remix when those keys are configured; media.notes.* and project.notes.* are always available. notes.read status defaults to pending; pass completed or all for finished tasks. Follow open note tasks only, then mark them done. Sticker requests use image.generate asSticker or image.generateStickerPack. Check capabilities_list domain/skill first.",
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
