import { z } from "zod";
import { registerCapability } from "../register";

registerCapability({
  id: "skill.image.generate",
  domain: "skill.image",
  title: "Generate image",
  summary:
    "Gemini image generation → import + place on timeline. Set asSticker for cutout stickers (host bakes transparent PNG).",
  verbs: ["skill"],
  targets: ["media", "timeline"],
  risk: "skill",
  skill: "image.generate",
  schema: z.object({
    skill: z.literal("image.generate"),
    prompt: z.string(),
    startMs: z.number().optional(),
    durationMs: z.number().optional(),
    aspectHint: z.string().optional(),
    /** Cutout sticker: Gemini greenscreen plate → host bakes transparent PNG + overlay lane. */
    asSticker: z.boolean().optional(),
  }),
  constraints: [
    "Use asSticker:true when the user wants a sticker, cutout, die-cut, transparent background, no-background graphic, OR a complex overlay infographic (calendar, pie/bar/line chart, diagram, flowchart, roadmap, stats card) — not a full scene still.",
    "Do NOT invent HTML/SVG/widget calendars or charts — generate them as asSticker images.",
    "Transparent / alpha PNG requests are cutouts: set asSticker:true. Host prompts Gemini with a green plate then bakes a real transparent PNG into media — do not ask Gemini for real transparency, and do NOT patch removeBg.",
    "Any sticker request is this skill with asSticker (or image.generateStickerPack for packs). Bundled 500 kinetic stickers are editor UI only — do not list or insert them. timeline.insertSticker is shape geometry only.",
    "Many small supporting icons or 2–3 expression/pose variants → image.generateStickerPack instead of calling this skill repeatedly. Packs land in media; place each sticker later with timeline.insertMedia.",
  ],
  examples: [
    {
      skill: "image.generate",
      prompt: "A cheerful cartoon taco wearing sunglasses",
      asSticker: true,
    },
    {
      skill: "image.generate",
      prompt: "A red rocket icon with transparent background",
      asSticker: true,
    },
    {
      skill: "image.generate",
      prompt: "A clean March 2026 calendar grid with labeled days",
      asSticker: true,
    },
    {
      skill: "image.generate",
      prompt: "A colorful pie chart showing market share segments with labels",
      asSticker: true,
    },
  ],
});

registerCapability({
  id: "skill.image.generateStickerPack",
  domain: "skill.image",
  title: "Generate sticker pack",
  summary:
    "Gemini greenscreen sheet → host splits + bakes separate transparent PNG stickers into the media bin. Place later with timeline.insertMedia. For small supporting icons or 2–3 variants of one subject.",
  verbs: ["skill"],
  targets: ["media"],
  risk: "skill",
  skill: "image.generateStickerPack",
  schema: z.object({
    skill: z.literal("image.generateStickerPack"),
    mode: z.enum(["icons", "variants"]).optional(),
    items: z.array(z.string()).min(2).max(9),
    style: z.string().optional(),
  }),
  constraints: [
    "Use for SMALL supporting elements reused across the video (icon packs) or 2–3 variants of the SAME subject (expressions/poses) — not hero/focused cutouts.",
    "Hero stickers, calendars, charts, diagrams, roadmaps, stats cards → image.generate with asSticker:true instead.",
    "mode=icons: 2–9 distinct small icons/props. mode=variants: 2–3 expressions/poses of one identity (landscape sheet).",
    "Host builds a fixed green-screen grid, splits cells, and bakes transparent PNGs into the media bin. Returns mediaIds. Place each sticker later with timeline.insertMedia at the scene times it belongs — do NOT patch removeBg and do not ask Gemini for real alpha.",
    "Pass items as short labels (one per sticker). Optional style shares look across an icons pack.",
  ],
  examples: [
    {
      skill: "image.generateStickerPack",
      mode: "icons",
      items: ["tiny house", "key", "red X over lease", "upward arrow"],
      style: "flat Vox explainer icon, bold outlines",
    },
    {
      skill: "image.generateStickerPack",
      mode: "variants",
      items: ["person smiling", "person frowning", "person waving"],
    },
  ],
});

registerCapability({
  id: "skill.image.editFrame",
  domain: "skill.image",
  title: "Edit frame",
  summary: "Gemini edit of composite or source plate → place result",
  verbs: ["skill"],
  targets: ["media", "timeline"],
  risk: "skill",
  skill: "image.editFrame",
  schema: z.object({
    skill: z.literal("image.editFrame"),
    prompt: z.string(),
    source: z.enum(["composite", "media"]).optional(),
    clipId: z.string().optional(),
    startMs: z.number().optional(),
  }),
});

registerCapability({
  id: "skill.voice.generate",
  domain: "skill.voice",
  title: "Generate voiceover",
  summary:
    "ElevenLabs TTS with emotion/voice_settings → import audio; word timestamps via STT (alignWords default true; does not auto-create captions)",
  verbs: ["skill"],
  targets: ["media", "timeline"],
  risk: "skill",
  skill: "voice.generate",
  schema: z.object({
    skill: z.literal("voice.generate"),
    text: z.string(),
    voiceId: z.string().optional(),
    /** Soft emotion → expressive voice_settings (avoid flat defaults). */
    emotion: z.string().optional(),
    voiceSettings: z
      .object({
        stability: z.number().optional(),
        similarity_boost: z.number().optional(),
        style: z.number().optional(),
        use_speaker_boost: z.boolean().optional(),
      })
      .optional(),
    stability: z.number().optional(),
    style: z.number().optional(),
    startMs: z.number().optional(),
    trackId: z.string().optional(),
    /** Run STT after TTS and persist words on the media (default true). */
    alignWords: z.boolean().optional(),
  }),
  constraints: [
    "Always pass emotion (happy|excited|surprised|sad|concerned|angry|serious|neutral) or voiceSettings.style (0.15–0.4) — omitting style made VO sound flat.",
  ],
  examples: [
    {
      skill: "voice.generate",
      text: "Hey — it's really good to see you.",
      emotion: "happy",
    },
  ],
});

registerCapability({
  id: "skill.sfx.generate",
  domain: "skill.sfx",
  title: "Generate sound effect",
  summary:
    "ElevenLabs text-to-SFX → import audio clip (API key only; no Voice ID)",
  verbs: ["skill"],
  targets: ["media", "timeline"],
  risk: "skill",
  skill: "sfx.generate",
  schema: z.object({
    skill: z.literal("sfx.generate"),
    text: z.string(),
    prompt: z.string().optional(),
    durationSeconds: z.number().optional(),
    durationMs: z.number().optional(),
    loop: z.boolean().optional(),
    promptInfluence: z.number().optional(),
    startMs: z.number().optional(),
    trackId: z.string().optional(),
  }),
  constraints: [
    "Describe the sound in natural language (action, setting, atmosphere).",
    "Optional durationSeconds 0.5–30; omit to let the model choose length.",
    "Does not use Voice ID — only the ElevenLabs API key.",
  ],
  examples: [
    {
      skill: "sfx.generate",
      text: "Soft rain against a window in a quiet apartment",
      durationSeconds: 4,
    },
  ],
});

registerCapability({
  id: "skill.canvas.generate",
  domain: "skill.canvas",
  title: "Generate canvas overlay",
  summary:
    "Claude synthesizes a deterministic Canvas2D overlay program and places it on a canvas track",
  verbs: ["skill"],
  targets: ["timeline"],
  risk: "skill",
  skill: "canvas.generate",
  schema: z.object({
    skill: z.literal("canvas.generate"),
    prompt: z.string(),
    startMs: z.number().optional(),
    durationMs: z.number().optional(),
    trackId: z.string().optional(),
  }),
  constraints: [
    "Use for HUDs, lower-thirds, kinetic graphics, glitch/VFX overlays — not full scene stills (use image.generate).",
    "Requires Anthropic API key in Settings → AI (same key as chat).",
    "After place, tune via document_patch canvas.params.* or canvas.block.<id>, or remix with canvas.remix.",
  ],
  examples: [
    {
      skill: "canvas.generate",
      prompt: "Futuristic drone targeting reticle with altitude telemetry",
      durationMs: 5000,
    },
  ],
});

registerCapability({
  id: "skill.canvas.remix",
  domain: "skill.canvas",
  title: "Remix canvas overlay",
  summary: "Claude rewrites an existing canvas clip's code from a prompt",
  verbs: ["skill"],
  targets: ["clip"],
  risk: "skill",
  skill: "canvas.remix",
  schema: z.object({
    skill: z.literal("canvas.remix"),
    prompt: z.string(),
    clipId: z.string(),
    blockId: z.string().optional(),
  }),
  constraints: [
    "clipId must be an existing kind=canvas clip",
    "Pass blockId to rewrite only that canvas block; omit blockId to remix the whole program.",
    "Requires Anthropic API key in Settings → AI (same key as chat).",
  ],
});
