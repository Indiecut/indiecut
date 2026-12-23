import { z } from "zod";
import { registerCapability } from "../register";
import { registerRecipe } from "../buildCatalog";

registerRecipe(
  "media-import.md",
  `# media.import

Import local files into the open project media library.

## Call
- import_media { path } — one file
- import_media { paths: ["/abs/a.png", "/abs/b.mp4"] } — up to 16 files
- Relative paths resolve under the open project folder
- file:// URLs are accepted

## After import
Returns mediaId / mediaIds. Place audio/video/image with timeline_edit insertMedia.
Load glb/gltf in a three program with utils.getModel(mediaId).
Does not put clips on the timeline.

## Supported
png, jpg, jpeg, webp, bmp, gif, mp4, mov, m4v, webm, mkv, avi,
mp3, wav, aac, m4a, flac, ogg, glb, gltf.

Download http(s) URLs to a local file first.
`,
);

registerCapability({
  id: "media.import",
  domain: "media",
  title: "Import media files",
  summary:
    "Import local image, video, audio, or glb/gltf files into the project media library; then place audio/video/image with insertMedia",
  verbs: ["import"],
  targets: ["media"],
  risk: "safe",
  schema: z
    .object({
      path: z.string().optional(),
      paths: z.array(z.string()).min(1).max(16).optional(),
    })
    .refine((value) => Boolean(value.path) !== Boolean(value.paths), {
      message: "Pass path or paths, not both",
    }),
  recipeRef: "media-import.md",
  constraints: [
    "Requires an open project. Absolute paths, project-relative paths, and file:// URLs are accepted.",
    "Pass path for one file or paths for up to 16 files. Do not pass both.",
    "Supported: images (png/jpg/jpeg/webp/bmp), gif (converted to video), video (mp4/mov/m4v/webm/mkv/avi), audio (mp3/wav/aac/m4a/flac/ogg), and glb/gltf models.",
    "Import copies files into the media bin and returns mediaId(s). It does not place timeline clips.",
    "Place imported audio/video/image with timeline_edit insertMedia. Load glb/gltf in a three program with utils.getModel(mediaId).",
    "http(s) URLs are not fetched — download locally first, then pass the file path.",
    "inspect kind=media lists the library after import.",
  ],
  examples: [
    { path: "/Users/me/Downloads/product.png" },
    { paths: ["/tmp/broll.mp4", "/tmp/logo.png"] },
  ],
});
