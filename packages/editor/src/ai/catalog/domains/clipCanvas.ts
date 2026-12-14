import { z } from "zod";
import { registerCapability } from "../register";
import { registerRecipe } from "../buildCatalog";

registerRecipe(
  "clip-canvas.md",
  `# clip.canvas

Procedural Canvas2D overlay clip (kind=canvas).

## Create
- skill_run canvas.generate { prompt } invents a new overlay and saves it in the media bin
- canvas.remix { clipId, prompt } rewrites an existing overlay
- timeline_edit insertCanvas { canvasAssetId } reuses a bin overlay; insertCanvas { code } only when you already wrote the program

## Read before edit
- \`inspect\` kind=clip|selection returns full \`canvas.code\` (skim only has codeLength).
- For surgical edits: inspect → edit the body → document_patch path \`canvas.code\`.

## Patch paths
- \`canvas.params.text|color|speed|intensity|scale\`
- \`canvas.code\` — full function body for (ctx,w,h,t,dur,p,utils)
- \`canvas.name\` / \`canvas.category\`

## Render contract
code is BODY ONLY. Use utils.rand/noise (never Math.random). Transparent overlays only.

## Project media plates
- \`utils.getImage(mediaId)\` → CanvasImageSource or null (null-check before drawImage).
- Declare ids via \`canvas.params.mediaId\` / \`mediaIds\` (comma-separated) and/or string literals in getImage("…").
- Optional \`canvas.params.mediaAtMs\` — source time for video stills (default: clip local ms).
- Host preloads those assets for preview + export.
`,
);

registerCapability({
  id: "clip.canvas",
  domain: "clip",
  title: "Canvas overlay",
  summary:
    "Procedural canvas overlay params/code; utils.getImage(mediaId) for project media; generate via skill canvas.generate",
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
        mediaId: z.string().optional(),
        mediaIds: z.string().optional(),
        mediaAtMs: z.number().optional(),
      })
      .optional(),
  }),
  recipeRef: "clip-canvas.md",
  constraints: [
    "Paths: canvas.params.*, canvas.code, canvas.name, canvas.category",
    "utils.getImage(mediaId) draws project image/video stills; set params.mediaId or mediaIds; null-check result",
    "inspect(kind=clip|selection) includes canvas.code for surgical edits; skim does not",
    "Prefer skill_run for generating new overlays; use document_patch canvas.code for small edits",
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
