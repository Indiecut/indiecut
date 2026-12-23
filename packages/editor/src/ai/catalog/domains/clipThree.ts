import { z } from "zod";
import { registerCapability } from "../register";
import { registerRecipe } from "../buildCatalog";

registerRecipe(
  "clip-three.md",
  `# clip.three

Blocked Three.js program clip (kind=three). Agents write full Three.js. Host seeks and composites the plate.

## Create
- timeline_edit insertThree { code, name, startMs, durationMs, params }
- insertThree { threeAssetId } reuses a bin program
- background: params.background transparent (overlay) or studio (opaque)
- Do not pass scene JSON, sceneFile, overrides, or presetId

## Program contract
- Body of (THREE, scene, camera, renderer, w, h, t, dur, p, utils)
- Host owns the renderer, seek time t, and GPU dispose. Do not use requestAnimationFrame
- Blocked program required: /* @block id="vars" */ … /* @endblock */ then utils.run([...])
- Required blocks: vars, lights, camera, plus at least one object block (hero, floor, …)
- Only lights creates lights. Only camera moves the camera. vars holds colors, intensities, sizes
- Blocks return { setup?(ctx), update?(ctx) }
- Object/setup blocks ≤ 280 lines. Shared/vars/lights/camera ≤ 240
- THREE is injected. utils: block, run, rand, noise, clamp, lerp, eases, getImage, getModel
- Models: import a .glb/.gltf into the media bin, then utils.getModel(mediaId) (null-check)
- Textures: import an image, then utils.getImage(mediaId)

## Edit
- inspect clip returns three.blocks. Pass threeBlock=<id> to read one block
- document_patch three.code / three.block.<id> { code, expectedHash? } / three.blockOrder
- three.params.background / three.params.* / three.name
- Keep 2D HUD/titles on canvas or text tracks

## Notes
- inspect kind=timeline for clip boundaries
- Old JSON three clips show a replace error until swapped for a program
`,
);

registerCapability({
  id: "clip.three",
  domain: "clip",
  title: "Three.js program clip",
  summary:
    "Blocked Three.js program on a three track. Patch code or one block. Host renders the plate.",
  verbs: ["inspect", "patch"],
  targets: ["clip"],
  risk: "safe",
  schema: z.object({
    path: z.string(),
    value: z.unknown().optional(),
  }),
  constraints: [
    "Use timeline_edit insertThree with code or threeAssetId",
    "Programs must include vars, lights, camera, and an object block",
    "Patch three.block.<id> for surgical edits",
    "Load GLB with utils.getModel after importing the model into the media bin",
    "Keep 2D overlays on canvas/text tracks",
  ],
  recipeRef: "clip-three.md",
});
