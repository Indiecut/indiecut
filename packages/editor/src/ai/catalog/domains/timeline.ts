import { z } from "zod";
import { registerCapability } from "../register";
import { textPropsSchema } from "../textSchema";

const clipIdSchema = z.string().min(1);

registerCapability({
  id: "timeline.move",
  domain: "timeline",
  title: "Move clip",
  summary: "Move a clip to a new startMs and optional track",
  verbs: ["timeline"],
  targets: ["clip"],
  risk: "safe",
  schema: z.object({
    action: z.literal("move"),
    clipId: clipIdSchema.optional(),
    startMs: z.number(),
    trackId: z.string().optional(),
    collision: z.enum(["spill", "ripple", "none"]).optional(),
    snap: z.boolean().optional(),
  }),
  constraints: [
    "collision: spill (default, opens a new lane) | ripple (push later clips) | none (fail with collision_would_spill)",
    "snap defaults to false (no magnet)",
  ],
});

registerCapability({
  id: "timeline.trim",
  domain: "timeline",
  title: "Trim clip",
  summary: "Trim clip edges / duration (large trims may need Confirm)",
  verbs: ["timeline"],
  targets: ["clip"],
  risk: "review",
  schema: z.object({
    action: z.literal("trim"),
    clipId: clipIdSchema.optional(),
    startMs: z.number().optional(),
    durationMs: z.number().optional(),
    inMs: z.number().optional(),
    outMs: z.number().optional(),
  }),
});

registerCapability({
  id: "timeline.split",
  domain: "timeline",
  title: "Split clip",
  summary: "Split a clip at absolute atMs (defaults to playhead)",
  verbs: ["timeline"],
  targets: ["clip"],
  risk: "safe",
  schema: z.object({
    action: z.literal("split"),
    clipId: clipIdSchema.optional(),
    atMs: z.number().optional(),
  }),
});

registerCapability({
  id: "timeline.delete",
  domain: "timeline",
  title: "Delete clips",
  summary: "Ripple-delete one or more clips (multi-delete needs Confirm)",
  verbs: ["timeline"],
  targets: ["clip"],
  risk: "review",
  schema: z.object({
    action: z.literal("delete"),
    clipId: clipIdSchema.optional(),
    clipIds: z.array(clipIdSchema).optional(),
  }),
});

registerCapability({
  id: "timeline.insertText",
  domain: "timeline",
  title: "Insert text clip",
  summary:
    "Insert a text clip; pass content and/or runs for rich per-span styling",
  verbs: ["timeline"],
  targets: ["timeline"],
  risk: "safe",
  schema: textPropsSchema.extend({
    action: z.literal("insertText"),
    startMs: z.number().optional(),
    durationMs: z.number().optional(),
    trackId: z.string().optional(),
    preset: z.enum(["title", "body"]).optional(),
  }),
  constraints: [
    "Provide content and/or runs (runs join becomes content)",
    "Prefer runs when spans need different color/weight/gradient/highlight",
    "After insert, further style via document_patch on clip.text / text.runs",
  ],
});

registerCapability({
  id: "timeline.insertSticker",
  domain: "timeline",
  title: "Insert sticker",
  summary:
    "Insert a vector shape sticker only. stickerId shape or shape:<preset> (circle|star|hexagon|heart|arrow|…). Drawn stickers use skill_run image.generate asSticker or image.generateStickerPack.",
  verbs: ["timeline"],
  targets: ["timeline"],
  risk: "safe",
  schema: z.object({
    action: z.literal("insertSticker"),
    stickerId: z.string(),
    startMs: z.number().optional(),
    durationMs: z.number().optional(),
    trackId: z.string().optional(),
    stickerStyle: z.record(z.string(), z.unknown()).optional(),
  }),
  constraints: [
    "Kinetic / bundled 500 sticker catalog is editor UI only — agents cannot list or insert those ids",
    "Drawn stickers, icons, and cutouts → skill_run image.generate with asSticker:true, or image.generateStickerPack for packs (packs land in media; then insertMedia)",
    "Optional stickerStyle { shapePreset, points, fill, stroke, strokeWidth } on shape stickers",
  ],
});

registerCapability({
  id: "timeline.insertMedia",
  domain: "timeline",
  title: "Place media",
  summary:
    "Place an existing library audio, video, or image asset on the timeline; loopCount places back-to-back copies, startMsList places one copy per start time, volumeDb sets gain",
  verbs: ["timeline"],
  targets: ["timeline", "media"],
  risk: "safe",
  schema: z.object({
    action: z.literal("insertMedia"),
    mediaId: z.string(),
    startMs: z.number().optional(),
    durationMs: z.number().optional(),
    trackId: z.string().optional(),
    loopCount: z.number().int().min(1).max(64).optional(),
    startMsList: z.array(z.number()).min(1).max(500).optional(),
    volumeDb: z.number().optional(),
    returnClipIds: z.boolean().optional(),
    snap: z.boolean().optional(),
  }),
  status: "experimental",
  constraints: [
    "Media must already exist in the project media library",
    "Generated sticker-pack PNGs live in media — place each one here at the scene times it belongs",
    "Supports audio (audio lanes) and video/image (video/overlay lanes)",
    "loopCount (1-64) places N back-to-back copies",
    "startMsList (1-500 ms values) places one copy at each exact start time in one Undo; not combined with startMs or loopCount",
    "volumeDb sets audio.volumeDb on every placed copy (0 = unity); audio/video only",
    "Several copies return { count, firstClipId, lastClipId, trackIds }; pass returnClipIds:true for every clipId",
    "snap defaults to false",
  ],
});

registerCapability({
  id: "timeline.insertCanvas",
  domain: "timeline",
  title: "Insert canvas overlay",
  summary:
    "Place a procedural canvas overlay from canvasAssetId (media bin) or raw code. Prefer skill_run canvas.generate for new looks.",
  verbs: ["timeline"],
  targets: ["timeline"],
  risk: "safe",
  schema: z.object({
    action: z.literal("insertCanvas"),
    canvasAssetId: z.string().optional(),
    code: z.string().optional(),
    name: z.string().optional(),
    category: z.string().optional(),
    params: z.record(z.string(), z.unknown()).optional(),
    startMs: z.number().optional(),
    durationMs: z.number().optional(),
    trackId: z.string().optional(),
    snap: z.boolean().optional(),
  }),
  constraints: [
    "Invent overlays with skill_run canvas.generate; do not use canvas presets",
    "Reuse a bin overlay with canvasAssetId from inspect kind=media (kind=canvas)",
    "code must be a function body for (ctx,w,h,t,dur,p,utils) — validated before place",
    "Prefer a blocked body: /* @block id */ utils.block(...) /* @endblock */ then utils.run([...]). See clip.canvas recipe skeleton.",
    "Legacy flat bodies are still accepted. Draw blocks ≤ 120 lines; shared math/camera/prelude ≤ 240.",
    "Success returns clipId, trackId, canvasAssetId, and canvas.blocks hashes.",
  ],
  recipeRef: "clip-canvas.md",
});

registerCapability({
  id: "timeline.insertThree",
  domain: "timeline",
  title: "Insert Three.js program",
  summary:
    "Place a blocked Three.js program on a three track from code or threeAssetId.",
  verbs: ["timeline"],
  targets: ["timeline"],
  risk: "safe",
  schema: z.object({
    action: z.literal("insertThree"),
    threeAssetId: z.string().optional(),
    code: z.string().optional(),
    background: z.enum(["transparent", "studio"]).optional(),
    name: z.string().optional(),
    startMs: z.number().optional(),
    durationMs: z.number().optional(),
    trackId: z.string().optional(),
    snap: z.boolean().optional(),
  }),
  constraints: [
    "Pass blocked Three.js code or threeAssetId",
    "Reuse a bin program with threeAssetId from inspect kind=media (kind=three)",
    "background transparent overlays footage; studio is an opaque insert",
    "Patch the placed clip with document_patch three.block.<id> or three.code",
  ],
  recipeRef: "clip-three.md",
});

registerCapability({
  id: "timeline.duplicateClip",
  domain: "timeline",
  title: "Duplicate clip",
  summary:
    "Duplicate one clip at the playhead (or startMs); returns the new clipId",
  verbs: ["timeline"],
  targets: ["clip"],
  risk: "safe",
  schema: z.object({
    action: z.literal("duplicateClip"),
    clipId: clipIdSchema.optional(),
    startMs: z.number().optional(),
  }),
  constraints: ["Linked A/V partner is not duplicated (link is dropped)"],
});

registerCapability({
  id: "timeline.deleteTrack",
  domain: "timeline",
  title: "Delete track",
  summary:
    "Delete a track by trackId; non-empty tracks need force:true (also deletes their clips)",
  verbs: ["timeline"],
  targets: ["track"],
  risk: "review",
  schema: z.object({
    action: z.literal("deleteTrack"),
    trackId: z.string(),
    force: z.boolean().optional(),
  }),
  constraints: [
    "Fails with track_not_empty when the track has clips and force !== true",
    "Fails when the track is locked",
  ],
});

registerCapability({
  id: "timeline.batch",
  domain: "timeline",
  title: "Batch timeline edits",
  summary:
    "Apply several timeline ops in one call via ops[]; top-level collision and snap apply to all ops",
  verbs: ["timeline"],
  targets: ["timeline"],
  risk: "review",
  schema: z.object({
    ops: z.array(z.object({ action: z.string() }).passthrough()).min(1),
    collision: z.enum(["spill", "ripple", "none"]).optional(),
    snap: z.boolean().optional(),
  }),
  constraints: [
    "ops run sequentially on the same working timeline (later ops see earlier results) as one Undo",
    "If any op fails the whole batch is rolled back and that failure is returned (failedOpIndex)",
    "collision: spill (default) | ripple | none; snap defaults to false",
  ],
});
