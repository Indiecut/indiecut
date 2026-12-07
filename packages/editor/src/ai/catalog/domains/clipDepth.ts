import { z } from "zod";
import { registerCapability } from "../register";
import { registerRecipe } from "../buildCatalog";

const animatableNumber = z.union([
  z.number(),
  z.object({
    staticValue: z.number(),
    keyframes: z
      .array(
        z.object({
          timeOffsetMs: z.number(),
          value: z.number(),
          easing: z.string().optional(),
        }),
      )
      .optional(),
  }),
]);

registerRecipe(
  "clip-adjust.md",
  `# clip.adjust

document_patch paths (NOT bare brightness): \`adjust.brightness\` | \`adjust.contrast\` | \`adjust.saturation\` | \`adjust.hue\`.

## Defaults / ranges (neutral = 0)
- brightness: default 0, typical [-1, 1]
- contrast: default 0, typical [-1, 1]
- saturation: default 0, typical [-1, 1]
- hue: default 0, degrees (e.g. -180..180)

Values are additive offsets, not multipliers. Passing 1.12 for brightness will blow out the image.

Static number or AnimatableProperty. Keyframe via keyframe.set with animPath adjust.*.
`,
);

registerRecipe(
  "clip-audio.md",
  `# clip.audio

document_patch paths MUST be nested under \`audio.\`:
- \`audio.volumeDb\` — gain in dB; default **0** (unity). Animatable.
- \`audio.fadeInMs\` / \`audio.fadeOutMs\` — fade durations in ms (numbers).
- \`audio.pitchSemitones\` — detune in semitones; default 0.

Or replace a partial blob: path \`audio\`, value = { volumeDb?, fadeInMs?, fadeOutMs?, pitchSemitones? }.

Do NOT send bare \`volumeDb\` / \`fadeInMs\` as top-level paths.
`,
);

registerRecipe(
  "clip-transition.md",
  `# clip.transition

Incoming transition on a clip. Inspect presets: \`inspect { kind: "transitions" }\`.

## Set (whole blob)
path \`transition\`, value:
\`\`\`
{ "presetId": "cross_dissolve", "durationMs": 500 }
\`\`\`

Valid presetIds (not "dissolve"): cross_dissolve, fade_to_black, slide_left, slide_right, flash, circle_wipe.

Aliases accepted: dissolve → cross_dissolve, fade → fade_to_black.

## Leaf
path \`transition.durationMs\` — number (ms).

## Unset
Unset is unsupported for transition; set a new transition or leave as-is.
`,
);

registerRecipe(
  "clip-filter.md",
  `# clip.filter

LUT filter on a video/image clip. Catalog: \`inspect { kind: "filters" }\`.

path \`filter\`, value:
\`\`\`
{ "lutId": "life_clear", "strength": 1 }
\`\`\`

- lutId: required (from catalog)
- strength: 0–1 lerp original→LUT; default **1**. Animatable via \`filter.strength\`.
`,
);

registerRecipe(
  "clip-effect.md",
  `# clip.effect

Effect params on an effect clip (or attached effect). Catalog: \`inspect { kind: "effects" }\`.

path \`effect\`, value:
\`\`\`
{ "effectId": "blur", "intensity": 1 }
\`\`\`

- effectId: blur | grain | vignette | shake (see catalog)
- intensity: 0–1; default **1**. Animatable via \`effect.intensity\`.
`,
);

registerCapability({
  id: "clip.transform3d",
  domain: "clip",
  title: "3D transform",
  summary: "rotateX/Y/Z, z depth, perspective",
  verbs: ["inspect", "patch", "keyframe"],
  targets: ["clip"],
  risk: "safe",
  schema: z.object({
    rotateX: animatableNumber.optional(),
    rotateY: animatableNumber.optional(),
    rotateZ: animatableNumber.optional(),
    z: animatableNumber.optional(),
    perspective: animatableNumber.optional(),
  }),
});

registerCapability({
  id: "clip.adjust",
  domain: "clip",
  title: "Color adjust",
  summary:
    "Brightness/contrast/saturation/hue via adjust.* paths; neutral default 0 (not 1)",
  verbs: ["inspect", "patch", "keyframe"],
  targets: ["clip"],
  risk: "safe",
  schema: z.object({
    brightness: animatableNumber.optional(),
    contrast: animatableNumber.optional(),
    saturation: animatableNumber.optional(),
    hue: animatableNumber.optional(),
  }),
  recipeRef: "clip-adjust.md",
  constraints: [
    "Paths: adjust.brightness|contrast|saturation|hue",
    "Neutral/default is 0 for all leaves — NOT 1.0",
    "brightness/contrast/saturation typical range [-1, 1]; hue in degrees",
  ],
  examples: [
    {
      op: "set",
      target: "clip",
      path: "adjust.brightness",
      value: 0.1,
    },
    {
      op: "set",
      target: "clip",
      path: "adjust.saturation",
      value: -0.2,
    },
  ],
});

registerCapability({
  id: "clip.audio",
  domain: "clip",
  title: "Audio mix",
  summary:
    "audio.volumeDb (default 0 dB), audio.fadeInMs/OutMs, audio.pitchSemitones",
  verbs: ["inspect", "patch", "keyframe"],
  targets: ["clip"],
  risk: "safe",
  schema: z.object({
    volumeDb: animatableNumber.optional(),
    fadeInMs: z.number().optional(),
    fadeOutMs: z.number().optional(),
    pitchSemitones: z.number().optional(),
  }),
  recipeRef: "clip-audio.md",
  constraints: [
    "Use nested paths audio.volumeDb / audio.fadeInMs / audio.fadeOutMs / audio.pitchSemitones",
    "volumeDb default/neutral is 0 (unity gain), not 1",
  ],
  examples: [
    {
      op: "set",
      target: "clip",
      path: "audio.volumeDb",
      value: -6,
    },
    {
      op: "set",
      target: "clip",
      path: "audio.fadeInMs",
      value: 200,
    },
  ],
});

registerCapability({
  id: "clip.speed",
  domain: "clip",
  title: "Speed / reverse",
  summary: "Clip playback speed and reversed flag",
  verbs: ["inspect", "patch"],
  targets: ["clip"],
  risk: "safe",
  schema: z.object({
    speed: z.number().positive().optional(),
    reversed: z.boolean().optional(),
  }),
});

registerCapability({
  id: "clip.crop",
  domain: "clip",
  title: "Crop",
  summary: "Geometric crop rect on media clips",
  verbs: ["inspect", "patch"],
  targets: ["clip"],
  risk: "safe",
  schema: z.object({
    crop: z.record(z.string(), z.unknown()).optional(),
  }),
});

registerCapability({
  id: "clip.removeBg",
  domain: "clip",
  title: "Remove background",
  summary: "Enable/disable chroma remove-bg on video/image clips",
  verbs: ["inspect", "patch"],
  targets: ["clip"],
  risk: "safe",
  schema: z.object({
    enabled: z.boolean().optional(),
    color: z.string().optional(),
  }),
});

registerCapability({
  id: "clip.masks",
  domain: "clip",
  title: "Masks",
  summary:
    "Geometric / text / custom-polygon masks on video/image. Set path masks to an array of { type, invert?, feather?, position?, size?, points? }; type custom uses points in ±0.5 space (min 3). Prefer replacing the whole points array when authoring. Also set masksEnabled true. Keyframe leaves via animPath masks.<id>.* including masks.<id>.points.<i>.x|y for morphing.",
  verbs: ["inspect", "patch", "keyframe"],
  targets: ["clip"],
  risk: "safe",
  schema: z.object({
    masksEnabled: z.boolean().optional(),
    masks: z.array(z.record(z.string(), z.unknown())).optional(),
  }),
});

registerCapability({
  id: "clip.stickerStyle",
  domain: "clip",
  title: "Sticker style",
  summary:
    "Sticker style on sticker clips. Kinetic: paletteKey/backingMode/strokeScale. Shape stickers (stickerId=shape): shapePreset (circle|star|hexagon|…|custom), points (±0.5), fill, stroke, strokeWidth, opacity.",
  verbs: ["inspect", "patch"],
  targets: ["clip"],
  risk: "safe",
  schema: z.object({
    stickerStyle: z.record(z.string(), z.unknown()),
  }),
});

registerCapability({
  id: "clip.filter",
  domain: "clip",
  title: "Filter",
  summary: "LUT filter via filter { lutId, strength }; catalog inspect kind=filters",
  verbs: ["inspect", "patch", "keyframe"],
  targets: ["clip"],
  risk: "safe",
  schema: z.object({
    lutId: z.string().optional(),
    strength: animatableNumber.optional(),
    category: z.string().optional(),
  }),
  recipeRef: "clip-filter.md",
  constraints: [
    "path filter with { lutId, strength }; strength default 1 (0–1)",
    "List lutIds via inspect kind=filters or assets.filters",
  ],
  examples: [
    {
      op: "set",
      target: "clip",
      path: "filter",
      value: { lutId: "movies_teal_orange", strength: 0.85 },
    },
  ],
});

registerCapability({
  id: "clip.effect",
  domain: "clip",
  title: "Effect",
  summary:
    "Effect via effect { effectId, intensity }; catalog inspect kind=effects",
  verbs: ["inspect", "patch", "keyframe"],
  targets: ["clip"],
  risk: "safe",
  schema: z.object({
    effectId: z.string().optional(),
    intensity: animatableNumber.optional(),
  }),
  recipeRef: "clip-effect.md",
  constraints: [
    "path effect with { effectId, intensity }; intensity default 1 (0–1)",
    "List effectIds via inspect kind=effects",
  ],
  examples: [
    {
      op: "set",
      target: "clip",
      path: "effect",
      value: { effectId: "vignette", intensity: 0.7 },
    },
  ],
});

registerCapability({
  id: "clip.transition",
  domain: "clip",
  title: "Transition",
  summary:
    "Incoming transition { presetId, durationMs }; catalog inspect kind=transitions",
  verbs: ["inspect", "patch"],
  targets: ["clip"],
  risk: "safe",
  schema: z.object({
    presetId: z.string().optional(),
    durationMs: z.number().positive().optional(),
    direction: z.enum(["left", "right", "up", "down"]).optional(),
    intensity: z.number().optional(),
  }),
  recipeRef: "clip-transition.md",
  constraints: [
    "Use presetId (e.g. cross_dissolve), NOT type: dissolve",
    "Default durationMs 500; unset_unsupported for transition",
    "List presets via inspect kind=transitions",
  ],
  examples: [
    {
      op: "set",
      target: "clip",
      path: "transition",
      value: { presetId: "cross_dissolve", durationMs: 600 },
    },
  ],
});

registerCapability({
  id: "clip.muteAudio",
  domain: "clip",
  title: "Mute clip audio",
  summary: "Mute embedded audio on a media clip",
  verbs: ["inspect", "patch"],
  targets: ["clip"],
  risk: "safe",
  schema: z.object({
    muteAudio: z.boolean(),
  }),
});
