import { z } from "zod";
import { registerCapability } from "../register";

registerCapability({
  id: "assets.stickers",
  domain: "assets",
  title: "Sticker catalog",
  summary: "List sticker ids available for timeline.insertSticker",
  verbs: ["inspect"],
  targets: ["assets"],
  risk: "safe",
  schema: z.object({}),
  constraints: [
    "Use inspect kind=stickers or timeline.insertSticker after listing",
  ],
});

registerCapability({
  id: "assets.transitions",
  domain: "assets",
  title: "Transition presets",
  summary:
    "List transition presetIds for clip.transition (cross_dissolve, fade_to_black, …)",
  verbs: ["inspect"],
  targets: ["assets"],
  risk: "safe",
  schema: z.object({}),
  constraints: [
    "inspect kind=transitions → { id, name, category, defaultDurationMs }",
    "Apply via document_patch path transition { presetId, durationMs }",
  ],
});

registerCapability({
  id: "assets.filters",
  domain: "assets",
  title: "Filter / LUT catalog",
  summary: "List lutIds for clip.filter (life_clear, movies_teal_orange, …)",
  verbs: ["inspect"],
  targets: ["assets"],
  risk: "safe",
  schema: z.object({}),
  constraints: [
    "inspect kind=filters → { id, name, category }",
    "Apply via document_patch path filter { lutId, strength }",
  ],
});

registerCapability({
  id: "assets.effects",
  domain: "assets",
  title: "Effect catalog",
  summary: "List effectIds for clip.effect (blur, grain, vignette, shake)",
  verbs: ["inspect"],
  targets: ["assets"],
  risk: "safe",
  schema: z.object({}),
  constraints: [
    "inspect kind=effects → { id, name, category }",
    "Apply via document_patch path effect { effectId, intensity }",
  ],
});
