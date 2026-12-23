import { z } from "zod";
import { registerCapability } from "../register";
import { registerRecipe } from "../buildCatalog";

registerRecipe(
  "clip-canvas.md",
  `# clip.canvas

Procedural Canvas2D overlay clip (kind=canvas). Programs are one stored body, split into isolated blocks.

## Create
- skill_run canvas.generate { prompt } invents a new blocked overlay and saves it in the media bin
- canvas.remix { clipId, prompt, blockId? } rewrites the whole program, or only one block when blockId is set
- timeline_edit insertCanvas { canvasAssetId } reuses a bin overlay
- insertCanvas { code } when you already wrote the program. Prefer a blocked body (skeleton below). A flat legacy body is still accepted.

## Read before edit
- \`inspect\` kind=clip|selection returns \`canvas.blocks\` (id, hash, deps, lineCount, maxLines, summary) and \`blockOrder\`.
- Blocked programs omit full \`canvas.code\` (\`codeOmitted: true\`). Pass \`canvasBlock: "hud"\` to read that block plus dependency sources.
- Pass \`includeCanvasCode: true\` only when you must see the whole program.
- Legacy overlays (no @block markers) still return full \`canvas.code\` as block \`main\`.

## Patch paths
- \`canvas.params.text|color|speed|intensity|scale\`
- \`canvas.block.<id>\` — replace or add one block. Value: \`{ code, expectedHash? }\` or a code string. \`expectedHash\` is optional; pass it when you have the latest hash from inspect or the previous mutation. Code is the inner \`utils.block("id", [...deps], factory)\` source.
- \`canvas.blockOrder\` — string[] draw order for \`utils.run\`
- unset \`canvas.block.<id>\` to remove a block that nothing depends on
- \`canvas.code\` — full body; prefer block patches. Blocked programs are linted.
- \`canvas.name\` / \`canvas.category\`
- insertCanvas and canvas mutations return \`canvas.blocks\` with fresh hashes so the next patch can skip an extra inspect.

## Block contract
- Host runtime: \`utils.block(id, deps, factory)\` and \`utils.run(["layout","hud"])\`
- Markers: \`/* @block id="hud" */\` … \`/* @endblock */\`
- Each block must call \`utils.block("<same id>", [...deps], factory)\`
- Draw blocks (\`draw()\` present, and id is not a shared helper) ≤ 120 lines
- Shared blocks ≤ 240 lines: ids math/camera/prelude/shared/lib/layout/wave/helpers/util/projection/geom, or any block with no \`draw()\`
- A singleton wrapped \`main\` may be larger until split
- Layout/data blocks return plain objects. Draw blocks return \`{ draw() { ... } }\`
- Draw order is \`utils.run([...])\`, back to front
- Deps must name existing blocks. Host provides the registry — do not paste an IIFE.

## insertCanvas skeleton
\`\`\`js
/* @block id="math" */
utils.block("math", [], () => ({
  project(x, y, z, cam) { return { x: x * cam.scale, y: y * cam.scale }; },
}));
/* @endblock */

/* @block id="camera" */
utils.block("camera", ["math"], (math) => ({ scale: 1, math }));
/* @endblock */

/* @block id="ocean" */
utils.block("ocean", ["camera"], (camera) => ({
  draw() { ctx.fillStyle = p.color; ctx.fillRect(0, h * 0.55, w, h * 0.45); },
}));
/* @endblock */

/* @block id="boat" */
utils.block("boat", ["camera"], (camera) => ({
  draw() { ctx.fillRect(w * 0.45, h * 0.48, w * 0.1, h * 0.06); },
}));
/* @endblock */

/* @block id="wake" */
utils.block("wake", ["camera"], (camera) => ({
  draw() { ctx.globalAlpha = 0.35 * utils.fade; ctx.fillRect(w * 0.4, h * 0.54, w * 0.2, 4); },
}));
/* @endblock */

utils.run(["math", "camera", "ocean", "boat", "wake"]);
\`\`\`

3D-style split: math → camera → ocean → boat → wake. Patch only \`canvas.block.wake\` to change the Kelvin wake.

## Local utils shim
Use this to dry-run a blocked body in Node before MCP. Host utils also include clamp/lerp/easing/rand/noise/getImage.

\`\`\`js
function createCanvasBlockShim() {
  const blocks = new Map();
  const resolve = (id, stack = []) => {
    const b = blocks.get(id);
    if (!b) throw new Error("Missing canvas block: " + id);
    if (b.ready) return b.api;
    if (stack.includes(id)) throw new Error("Circular canvas block dep: " + id);
    b.api = b.factory(...b.deps.map((d) => resolve(d, stack.concat(id))));
    b.ready = true;
    return b.api;
  };
  return {
    block(id, deps, factory) { blocks.set(id, { deps: deps || [], factory, api: null, ready: false }); },
    run(order) {
      for (const id of order || [...blocks.keys()]) {
        const api = resolve(id);
        if (typeof api === "function") api();
        else if (api && typeof api.draw === "function") api.draw();
      }
    },
    clamp: (v, a, b) => Math.max(a, Math.min(b, v)),
    lerp: (a, b, t) => a + (b - a) * t,
    rand(seed) { const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453123; return x - Math.floor(x); },
    fade: 1, localT: 0, progress: 0,
  };
}
// new Function("ctx","w","h","t","dur","p","utils", code)(ctx, 1920, 1080, 0, 8, params, createCanvasBlockShim())
\`\`\`

## Render contract
code is BODY ONLY. Use utils.rand/noise (never Math.random). Transparent overlays only.
Use utils.font(family, weight, sizePx) for bundled faces and utils.strokeDraw(ctx, points, progress) for self-drawing lines.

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
    "Procedural canvas overlay params/blocks; patch one block at a time; utils.getImage(mediaId) for project media; generate via skill canvas.generate",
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
    "Paths: canvas.params.*, canvas.block.<id>, canvas.blockOrder, canvas.code, canvas.name, canvas.category",
    "Inspect with canvasBlock=<id> to read one block + dependency sources; do not resend huge canvas.code",
    "document_patch canvas.block.<id> with { code, expectedHash? }. expectedHash is optional.",
    "insertCanvas and canvas mutations return canvas.blocks hashes for the next patch",
    "Draw blocks ≤ 120 lines; shared math/camera/prelude or no-draw blocks ≤ 240",
    "utils.getImage(mediaId) draws project image/video stills; set params.mediaId or mediaIds; null-check result",
    "utils.font(family, weight, sizePx) returns a ctx.font string for bundled faces; utils.strokeDraw(ctx, points, progress) strokes a polyline from 0–1",
    "Prefer skill_run for generating new overlays; remix with blockId when only one feature should change",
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
      path: "canvas.block.hud",
      value: {
        code: 'utils.block("hud", ["layout"], (layout) => ({ draw() { ctx.fillStyle = p.color; ctx.fillText(p.text, layout.pad, layout.barY); } }));',
      },
    },
  ],
});
