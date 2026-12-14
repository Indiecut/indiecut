import { z } from "zod";
import { registerCapability } from "../register";
import { registerRecipe } from "../buildCatalog";

registerRecipe(
  "media-notes.md",
  `# media.notes

Notes on media-bin items are a **task list**. Each line is one job:
- \`- [ ]\` still to do
- \`- [x]\` already done

Plain lines and bullets are treated as open tasks. Host stores notes as a checklist.

## Read
- inspect kind=media → openTasks + openCount + doneCount (completed text is omitted)
- inspect kind=clip|selection → openMediaNoteTasks and done counts
- skill_run media.notes.read { mediaId?, status?: "pending"|"completed"|"all" }
  - default status is pending
  - status completed returns only finished tasks
  - status all returns both lists
  - omit mediaId to use the selected media item, or list matching items

## Write
- skill_run media.notes.write { mediaId, notes }
- document_patch { target: "media", mediaId, path: "notes", value }
- empty notes / unset clears the note
- Host normalizes notes into \`- [ ]\` / \`- [x]\` lines

## Follow
When the user says use this media, follow the notes, or edit according to the notes:
1. Read the notes first.
2. Apply **open** tasks only. Skip \`- [x]\` items — they were finished earlier.
3. After those edits succeed, mark the completed items done with skill_run media.notes.complete { mediaId, tasks?: string[], indexes?: number[] }. Omit tasks/indexes to mark every remaining open task done.
4. If openTasks is empty, say the note tasks are already done instead of repeating them.

Do not invent instructions that contradict the notes.
`,
);

registerCapability({
  id: "media.notes",
  domain: "media",
  title: "Media notes",
  summary:
    "Read or write a media-bin task list. Open items are still to do; done items stay checked.",
  verbs: ["inspect", "patch", "skill"],
  targets: ["media"],
  risk: "safe",
  schema: z.object({
    mediaId: z.string().optional(),
    notes: z.string().optional(),
    tasks: z.array(z.string()).optional(),
    indexes: z.array(z.number()).optional(),
    status: z.enum(["pending", "completed", "all"]).optional(),
  }),
  recipeRef: "media-notes.md",
  constraints: [
    "inspect kind=media includes openTasks, openCount, and doneCount",
    "document_patch target=media mediaId=… path=notes",
    "skill_run media.notes.read / media.notes.write / media.notes.complete",
    "media.notes.read status defaults to pending; pass completed or all when you need finished tasks",
    "Follow only open tasks; after applying them, mark those items done with media.notes.complete",
    "If every task is already done, do not repeat the old instructions",
  ],
  examples: [
    {
      op: "set",
      target: "media",
      mediaId: "media_abc",
      path: "notes",
      value: "- [ ] Use as B-roll.\n- [ ] Keep original audio muted.",
    },
  ],
});

registerCapability({
  id: "skill.media.notes.read",
  domain: "skill.media",
  title: "Read media notes",
  summary:
    "Read pending or completed note tasks on a media item, the selected item, or matching items",
  verbs: ["skill"],
  targets: ["media"],
  risk: "safe",
  skill: "media.notes.read",
  schema: z.object({
    skill: z.literal("media.notes.read"),
    mediaId: z.string().optional(),
    status: z.enum(["pending", "completed", "all"]).optional(),
  }),
  constraints: [
    "Always available — no API key",
    "Omit mediaId to read the selected media item, or list items that match status",
    "status defaults to pending so completed history is not dumped on every follow-notes turn",
    "Pass status: completed to list finished tasks, or status: all when both lists are needed",
  ],
  examples: [
    { skill: "media.notes.read", mediaId: "media_abc", status: "pending" },
    { skill: "media.notes.read", mediaId: "media_abc", status: "completed" },
  ],
});

registerCapability({
  id: "skill.media.notes.write",
  domain: "skill.media",
  title: "Write media notes",
  summary: "Add, replace, or clear the task list on a media-bin item",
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
    "Host stores notes as a checklist: - [ ] open, - [x] done",
  ],
  examples: [
    {
      skill: "media.notes.write",
      mediaId: "media_abc",
      notes: "- [ ] Hero shot. Trim to the smile at 00:04.",
    },
  ],
});

registerCapability({
  id: "skill.media.notes.complete",
  domain: "skill.media",
  title: "Complete media note tasks",
  summary:
    "Mark checklist items done after applying them, so the next turn only sees remaining open tasks",
  verbs: ["skill"],
  targets: ["media"],
  risk: "safe",
  skill: "media.notes.complete",
  schema: z.object({
    skill: z.literal("media.notes.complete"),
    mediaId: z.string().optional(),
    tasks: z.array(z.string()).optional(),
    indexes: z.array(z.number()).optional(),
  }),
  constraints: [
    "Always available — no API key",
    "Call after the open note tasks have been applied",
    "Pass tasks (text) and/or indexes (0-based). Omit both to mark every open task done",
    "Done items stay in the notes as - [x] so later follow-notes requests skip them",
  ],
  examples: [
    {
      skill: "media.notes.complete",
      mediaId: "media_abc",
      tasks: ["Use as B-roll."],
    },
  ],
});
