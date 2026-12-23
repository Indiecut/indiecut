/**
 * Fallback MCP tool list (used before the renderer announces live defs).
 * Keep in sync with packages/editor/src/ai/mcp/mcpTools.ts.
 */

const PROTOCOL_TOOLS = [
  {
    name: "capabilities_list",
    description:
      "FIRST STEP for edits after inspect: list editable capabilities (compact index). Filter by query, domain, or skill. Then call capability_describe on an id before patching.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Optional search string" },
        domain: { type: "string", description: "Filter by domain id" },
        skill: { type: "string", description: "Filter by skill id" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "capability_describe",
    description:
      "REQUIRED before document_patch/timeline_edit for unfamiliar features: full contract for one capability id (JSON Schema, constraints, examples, recipe). Use an id from capabilities_list.",
    inputSchema: {
      type: "object",
      properties: {
        id: {
          type: "string",
          description: "Capability id from capabilities_list",
        },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "inspect",
    description:
      "START HERE: read live editor state. kind=timeline returns compact clip boundaries. kind=audioMix returns overlaps, fades, and mix peaks. Times are milliseconds.",
    inputSchema: {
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
        cueOffset: { type: "number" },
        cueLimit: { type: "number" },
        canvasBlock: { type: "string" },
        includeCanvasCode: { type: "boolean" },
        threeBlock: { type: "string" },
        includeThreeCode: { type: "boolean" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "audio_analyze",
    description:
      "READ audio: silence ranges, loudness, beat/onset markers, or word-level STT timestamps (ElevenLabs when configured). mode=words saves a transcript on the media and reuses it until the audio changes; force:true re-runs STT. Pass mediaId or clipId. With clipId also returns sequenceWords (timeline-absolute). Mode: silence|loudness|beats|words.",
    inputSchema: {
      type: "object",
      properties: {
        mode: {
          type: "string",
          enum: ["silence", "loudness", "beats", "words"],
        },
        mediaId: { type: "string" },
        clipId: { type: "string" },
        startMs: { type: "number" },
        endMs: { type: "number" },
        force: {
          type: "boolean",
          description:
            "For mode=words: re-run STT and overwrite the saved transcript",
        },
      },
      required: ["mode"],
      additionalProperties: false,
    },
  },
  {
    name: "import_media",
    description:
      "Import local image, video, audio, or glb/gltf files into the project media library. Pass path or paths (max 16). Returns mediaId(s). Does not place clips — use timeline_edit insertMedia after import. Download http(s) URLs to a local file first.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        paths: { type: "array", items: { type: "string" } },
      },
      additionalProperties: false,
    },
  },
  {
    name: "document_patch",
    description:
      "Apply property/style/keyframe ops (set/unset/keyframe.*) on clip, project, session, track, or media. Canvas: canvas.params.*, canvas.block.<id> { code, expectedHash }, canvas.blockOrder. Media notes: target=media, mediaId, path=notes. Project tasks: target=project, path=notes. Prefer capability_describe first. One call = one Undo. Not for split/move/delete — use timeline_edit.",
    inputSchema: {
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
              mediaId: { type: "string" },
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
          description: "Same as ops, as a JSON array string.",
        },
        opsFile: {
          type: "string",
          description: "Path to a JSON file with an ops array, or { ops: [...] }.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "timeline_edit",
    description:
      "Structural timeline ops via action=, ops[], opsJson, or opsFile: move, trim, split, delete, insertText/Sticker/Media/Canvas/Three, duplicateClip, deleteTrack, addTrack, reorderTrack. collision: none|ripple|spill; snap opt-in. insertMedia supports audio + loopCount. insertCanvas uses canvasAssetId or code; invent new overlays with skill_run canvas.generate. insertThree places a blocked Three.js program (code or threeAssetId; background transparent|studio).",
    inputSchema: {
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
            "deleteTrack",
            "addTrack",
            "reorderTrack",
          ],
        },
        ops: { type: "array", items: { type: "object" } },
        opsJson: { type: "string" },
        opsFile: { type: "string" },
        collision: {
          type: "string",
          enum: ["none", "ripple", "spill"],
        },
        snap: { type: "boolean" },
        loopCount: { type: "number" },
        force: { type: "boolean" },
        clipId: { type: "string" },
        clipIds: { type: "array", items: { type: "string" } },
        startMs: { type: "number" },
        durationMs: { type: "number" },
        inMs: { type: "number" },
        outMs: { type: "number" },
        atMs: { type: "number" },
        trackId: { type: "string" },
        content: { type: "string" },
        stickerId: {
          type: "string",
          description:
            "Vector shape only: shape or shape:<preset>. Drawn stickers use skill_run image.generate asSticker or image.generateStickerPack.",
        },
        mediaId: { type: "string" },
        canvasAssetId: {
          type: "string",
          description:
            "insertCanvas: reuse a generated overlay from the media bin",
        },
        threeAssetId: {
          type: "string",
          description: "insertThree: reuse a Three.js program from the media bin",
        },
        background: { type: "string" },
        presetId: { type: "string" },
        code: { type: "string" },
        name: { type: "string" },
        category: { type: "string" },
        params: { type: "object" },
        blendMode: { type: "string" },
        trackType: { type: "string" },
        index: { type: "number" },
      },
      additionalProperties: true,
    },
  },
  {
    name: "stage_capture",
    description:
      "Capture the CURRENT playhead as a cheap JPEG (composite or media plate). Does not seek — for a specific time use capture_frame; for a range use capture_storyboard.",
    inputSchema: {
      type: "object",
      properties: {
        mode: { type: "string", enum: ["composite", "media"] },
        clipId: { type: "string" },
        maxWidth: { type: "number" },
        quality: { type: "number" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "skill_run",
    description:
      "Run a skill: image.generate (asSticker:true → host bakes transparent PNG stickers/infographics), image.generateStickerPack (items[] → split + bake transparent PNGs into media; place later with insertMedia), image.editFrame, voice.generate (pass emotion or voiceSettings.style; optional voiceId; word timestamps by default; transcript saved on media; no auto captions), sfx.generate, captions.auto, canvas.generate, canvas.remix when those keys are configured; media.notes.* and project.notes.* are always available. notes.read status defaults to pending; pass completed or all for finished tasks. Follow open note tasks only, then mark them done. Sticker requests use image.generate asSticker or image.generateStickerPack. Check capabilities_list domain/skill first.",
    inputSchema: {
      type: "object",
      properties: {
        skill: { type: "string" },
        input: { type: "object" },
        prompt: { type: "string" },
        text: { type: "string" },
        mediaId: { type: "string" },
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
            "voice.generate: happy|excited|surprised|sad|concerned|angry|serious|neutral.",
        },
        voiceSettings: {
          type: "object",
          description: "voice.generate: ElevenLabs voice_settings.",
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
    },
  },
];

const VISION_TOOLS = [
  {
    name: "capture_frame",
    description:
      "VERIFY a single moment: seek compositor to atMs, capture downscaled JPEG composite, restore playhead. Times in ms. For animation ranges prefer capture_storyboard.",
    inputSchema: {
      type: "object",
      properties: {
        atMs: {
          type: "number",
          description: "Absolute timeline time in milliseconds",
        },
        maxWidth: {
          type: "number",
          description: "Long-edge px. Default 640, max 1024.",
        },
        quality: {
          type: "number",
          description: "JPEG quality 0.1–1. Default 0.65.",
        },
      },
      required: ["atMs"],
      additionalProperties: false,
    },
  },
  {
    name: "capture_storyboard",
    description:
      "VERIFY animation/transitions: N evenly spaced frames over [startMs, endMs] as one timestamped contact-sheet JPEG (default 4 frames, max 9). Times in ms.",
    inputSchema: {
      type: "object",
      properties: {
        startMs: { type: "number" },
        endMs: { type: "number" },
        frames: {
          type: "number",
          description: "Number of frames (default 4, max 9)",
        },
        maxWidth: {
          type: "number",
          description: "Total grid width in px. Default 640.",
        },
        quality: { type: "number" },
      },
      required: ["startMs", "endMs"],
      additionalProperties: false,
    },
  },
  {
    name: "render_preview",
    description:
      "VERIFY timing, audio mix, and picture together: compact audioMix peaks/overlaps, a 4-frame storyboard, and optional draft 720P encode when encode:true. Pass startMs/endMs to check a range. Default is fast (no encode).",
    inputSchema: {
      type: "object",
      properties: {
        startMs: { type: "number" },
        endMs: { type: "number" },
        encode: {
          type: "boolean",
          description: "When true, write a draft MP4 under app support /mcp-preview.",
        },
      },
      additionalProperties: false,
    },
  },
];

function getFallbackToolDefs() {
  return [...PROTOCOL_TOOLS, ...VISION_TOOLS];
}

module.exports = {
  getFallbackToolDefs,
  PROTOCOL_TOOLS,
  VISION_TOOLS,
};
