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
      "START HERE: read live editor state (selection, project, skim, track, clip, playhead, stickers, transitions, filters, effects, media). Project includes canvas/safeZone. Times are milliseconds.",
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
        cueOffset: { type: "number" },
        cueLimit: { type: "number" },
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
    name: "document_patch",
    description:
      "Apply property/style/keyframe ops (set/unset/keyframe.*) on clip, project, session, or track. Prefer capability_describe first. One call = one Undo. Not for split/move/delete — use timeline_edit.",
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
      },
      required: ["ops"],
      additionalProperties: false,
    },
  },
  {
    name: "timeline_edit",
    description:
      "Structural timeline ops via action= or ops[] batch: move, trim, split, delete, insertText/Sticker/Media/Canvas, duplicateClip, deleteTrack, addTrack, reorderTrack. collision: none|ripple|spill; snap opt-in. insertMedia supports audio + loopCount. insertCanvas uses presetId or code.",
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
            "duplicateClip",
            "deleteTrack",
            "addTrack",
            "reorderTrack",
          ],
        },
        ops: { type: "array", items: { type: "object" } },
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
        stickerId: { type: "string" },
        mediaId: { type: "string" },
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
      "Run a gated generation skill when configured in IndieCut Settings → AI: image.generate (asSticker:true for cutouts/AI stickers/infographics), image.editFrame, voice.generate (optional voiceId; word timestamps by default; transcript saved on media; no auto captions), sfx.generate, captions.auto, canvas.generate, canvas.remix. Bundled kinetic/shape stickers stay timeline_edit insertSticker. Check capabilities_list domain/skill first.",
    inputSchema: {
      type: "object",
      properties: {
        skill: { type: "string" },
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
];

function getFallbackToolDefs() {
  return [...PROTOCOL_TOOLS, ...VISION_TOOLS];
}

module.exports = {
  getFallbackToolDefs,
  PROTOCOL_TOOLS,
  VISION_TOOLS,
};
