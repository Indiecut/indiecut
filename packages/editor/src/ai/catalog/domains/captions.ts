import { z } from "zod";
import { registerCapability } from "../register";
import { registerRecipe } from "../buildCatalog";

registerRecipe(
  "captions-style.md",
  `# captions.style / caption.* document_patch

Requires an existing caption clip (skill_run captions.auto or UI).

## Paths
- \`caption.cues\` — replace whole cues array [{ id?, startMs, endMs, text, style? }]
- \`caption.style\` or \`caption.style.<leaf>\` — shared TextProps look (fontSize, color, strokeWidth, …)
- \`caption.display\` or \`caption.display.<leaf>\` — karaoke / highlight:
  - wordHighlight (bool), highlightColor, highlightBackgroundColor, highlightBackgroundAlpha
  - highlightZoom, highlightEnergyZoom, backgroundColor, backgroundAlpha, displayStyle
- \`caption.position\` — top | bottom | center
- \`caption.offsetX\` / \`caption.offsetY\` — layout px from frame center / edge
- \`caption.wrapWidth\` — 0.2–1 fraction of frame width (max words/line via width + fontSize)
- \`caption.speed\` — cue timing speed (1 = original)

## Presets (apply fields yourself)
Caption look presets live in the UI; invent the look by writing caption.style fields. Karaoke: wordHighlight=true + bright highlightColor.

## Safe zone
Use inspect(kind=project).safeZone insets when placing captions for TikTok 9:16.

## Visual QA
capture_frame at a cue mid-time — captions render on the active canvas JPEG.
`,
);

registerCapability({
  id: "captions.auto",
  domain: "captions",
  title: "Auto captions",
  summary:
    "Run auto-caption job on timeline speech (Whisper on-device, or ElevenLabs when configured)",
  verbs: ["skill"],
  targets: ["captions", "timeline"],
  risk: "skill",
  skill: "captions.auto",
  schema: z.object({
    skill: z.literal("captions.auto"),
    language: z.string().optional(),
    provider: z.enum(["whisper", "elevenlabs"]).optional(),
  }),
  constraints: [
    "Requires audible speech on the timeline",
    "provider=elevenlabs requires an ElevenLabs API key in Settings → AI → Voice",
  ],
});

registerCapability({
  id: "captions.cues",
  domain: "captions",
  title: "Caption cues",
  summary: "Patch cue text/timing on a caption clip via caption.cues",
  verbs: ["inspect", "patch"],
  targets: ["clip"],
  risk: "review",
  schema: z.object({
    clipId: z.string(),
    cues: z.array(
      z.object({
        id: z.string().optional(),
        startMs: z.number().optional(),
        endMs: z.number().optional(),
        text: z.string().optional(),
      }),
    ),
  }),
});

registerCapability({
  id: "captions.style",
  domain: "captions",
  title: "Caption style & karaoke display",
  summary:
    "caption.style / caption.display (wordHighlight, colors, zoom), position, wrapWidth, offsets",
  verbs: ["inspect", "patch"],
  targets: ["clip"],
  risk: "safe",
  schema: z.object({
    style: z.record(z.string(), z.unknown()).optional(),
    display: z
      .object({
        displayStyle: z.enum(["full", "line", "word", "reveal"]).optional(),
        wordHighlight: z.boolean().optional(),
        backgroundColor: z.string().optional(),
        backgroundAlpha: z.number().optional(),
        highlightColor: z.string().optional(),
        highlightBackgroundColor: z.string().optional(),
        highlightBackgroundAlpha: z.number().optional(),
        highlightZoom: z.boolean().optional(),
        highlightEnergyZoom: z.boolean().optional(),
      })
      .optional(),
    position: z.enum(["top", "bottom", "center"]).optional(),
    offsetX: z.number().optional(),
    offsetY: z.number().optional(),
    wrapWidth: z.number().optional(),
    speed: z.number().optional(),
  }),
  recipeRef: "captions-style.md",
  constraints: [
    "Paths: caption.style.*, caption.display.*, caption.position, caption.offsetX/Y, caption.wrapWidth, caption.speed",
    "Requires an existing caption clip",
  ],
  examples: [
    {
      op: "set",
      target: "clip",
      path: "caption.display.wordHighlight",
      value: true,
    },
    {
      op: "set",
      target: "clip",
      path: "caption.display.highlightColor",
      value: "#facc15",
    },
    {
      op: "set",
      target: "clip",
      path: "caption.wrapWidth",
      value: 0.86,
    },
  ],
});
