import { z } from "zod";
import { registerCapability } from "../register";
import { registerRecipe } from "../buildCatalog";

registerRecipe(
  "media-notes.md",
  `# media.notes

Notes live on media-bin items (video/audio/image and canvas overlays). They are a usage guide, edit brief, or personal reminder.

## Read
- inspect kind=media → hasNotes + notes
- inspect kind=clip|selection → clip.mediaNotes when the source media has notes
- skill_run media.notes.read { mediaId? } — omit mediaId to use the selected media item, or list items that have notes

## Write
- skill_run media.notes.write { mediaId, notes }
- document_patch { target: "media", mediaId, path: "notes", value }
- empty notes / unset clears the note

## Use
When the user says use this media, follow the notes, or edit according to the notes: read the notes first, then apply them. Do not invent instructions that contradict the notes.
`,
);

registerCapability({
  id: "media.notes",
  domain: "media",
  title: "Media notes",
  summary:
    "Read or write notes attached to a media-bin item (guide, usage brief, personal reminder)",
  verbs: ["inspect", "patch", "skill"],
  targets: ["media"],
  risk: "safe",
  schema: z.object({
    mediaId: z.string().optional(),
    notes: z.string().optional(),
  }),
  recipeRef: "media-notes.md",
  constraints: [
    "inspect kind=media includes notes when present",
    "document_patch target=media mediaId=… path=notes",
    "skill_run media.notes.read / media.notes.write",
    "Follow notes when the user says to use the media or edit according to its notes",
  ],
  examples: [
    {
      op: "set",
      target: "media",
      mediaId: "media_abc",
      path: "notes",
      value: "Use as B-roll. Keep original audio muted.",
    },
  ],
});

registerCapability({
  id: "skill.media.notes.read",
  domain: "skill.media",
  title: "Read media notes",
  summary:
    "Read notes attached to a media item, the selected media item, or every item that has notes",
  verbs: ["skill"],
  targets: ["media"],
  risk: "safe",
  skill: "media.notes.read",
  schema: z.object({
    skill: z.literal("media.notes.read"),
    mediaId: z.string().optional(),
  }),
  constraints: [
    "Always available — no API key",
    "Omit mediaId to read the selected media item, or list items that have notes",
  ],
  examples: [{ skill: "media.notes.read", mediaId: "media_abc" }],
});

registerCapability({
  id: "skill.media.notes.write",
  domain: "skill.media",
  title: "Write media notes",
  summary: "Add, replace, or clear notes on a media-bin item",
  verbs: ["skill"],
  targets: ["media"],
  risk: "safe",
  skill: "media.notes.write",
  schema: z.object({
    skill: z.literal("media.notes.write"),
    mediaId: z.string(),
    notes: z.string(),
  }),
  constraints: [
    "Always available — no API key",
    "Pass notes: \"\" to clear",
    "Works for video/audio/image media and canvas overlays in the Media bin",
  ],
  examples: [
    {
      skill: "media.notes.write",
      mediaId: "media_abc",
      notes: "Hero shot. Trim to the smile at 00:04.",
    },
  ],
});
