import { z } from "zod";
import { registerCapability } from "../register";
import { registerRecipe } from "../buildCatalog";

registerRecipe(
  "clip-canvas.md",
  `# clip.canvas

Procedural Canvas2D overlay clip (kind=canvas).

## Create
- timeline_edit insertCanvas with presetId: tactical_hud | kinetic_lower_third | spectrum_halo | vhs_camcorder
- OR skill_run canvas.generate { prompt } / canvas.remix { clipId, prompt }

## Patch paths
- \`canvas.params.text|color|speed|intensity|scale\`
- \`canvas.code\` — full function body for (ctx,w,h,t,dur,p,utils)
- \`canvas.name\` / \`canvas.category\`

## Render contract
code is BODY ONLY. Use utils.rand/noise (never Math.random). Transparent overlays only.
`,
);

registerCapability({
  id: "clip.canvas",
  domain: "clip",
  title: "Canvas overlay",
  summary:
    "Procedural canvas overlay params/code; generate via skill canvas.generate",
  verbs: ["inspect", "patch"],
  targets: ["clip"],
  risk: "safe",
  schema: z.object({
    name: z.string().optional(),
    category: z.string().optional(),
    code: z.string().optional(),
    params: z
      .object({
        text: z.string().optional(),
        color: z.string().optional(),
        speed: z.number().optional(),
        intensity: z.number().optional(),
        scale: z.number().optional(),
      })
      .optional(),
  }),
  recipeRef: "clip-canvas.md",
  constraints: [
    "Paths: canvas.params.*, canvas.code, canvas.name, canvas.category",
    "Prefer skill_run for generating new overlays",
  ],
  examples: [
    {
      op: "set",
      target: "clip",
      path: "canvas.params.color",
      value: "#f472b6",
    },
    {
      op: "set",
      target: "clip",
      path: "canvas.params.text",
      value: "LIVE",
    },
  ],
});
