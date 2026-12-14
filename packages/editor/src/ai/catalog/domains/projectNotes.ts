import { z } from "zod";
import { registerCapability } from "../register";
import { registerRecipe } from "../buildCatalog";

registerRecipe(
  "project-notes.md",
  `# project.notes

Project info has a **task list**, same checklist as media notes:
- \`- [ ]\` still to do
- \`- [x]\` already done

## Read
- inspect kind=project → openTasks + openCount + doneCount
- skill_run project.notes.read { status?: "pending"|"completed"|"all" }
  - default status is pending
  - status completed returns only finished tasks
  - status all returns both lists

## Write
- skill_run project.notes.write { notes }
- document_patch { target: "project", path: "notes", value }
- empty notes / unset clears the list

## Follow
When the user asks to follow project notes, or edit according to project info tasks:
1. Read pending project tasks first.
2. Apply only open tasks.
3. After those edits succeed, mark them done with project.notes.complete.
4. If openTasks is empty, say the project tasks are already done.

Media-bin tasks stay on media.notes.*. Project tasks are the Project info list.
`,
);

registerCapability({
  id: "project.notes",
  domain: "project",
  title: "Project tasks",
  summary:
    "Read or write the project-level task list on Project info. Open items are still to do; done items stay checked.",
  verbs: ["inspect", "patch", "skill"],
  targets: ["project"],
  risk: "safe",
  schema: z.object({
    notes: z.string().optional(),
    tasks: z.array(z.string()).optional(),
    indexes: z.array(z.number()).optional(),
    status: z.enum(["pending", "completed", "all"]).optional(),
  }),
  recipeRef: "project-notes.md",
  constraints: [
    "inspect kind=project includes openTasks, openCount, and doneCount",
    "document_patch target=project path=notes",
    "skill_run project.notes.read / project.notes.write / project.notes.complete",
    "project.notes.read status defaults to pending; pass completed or all when finished tasks are needed",
    "Follow only open project tasks; after applying them, mark those items done",
  ],
  examples: [
    {
      op: "set",
      target: "project",
      path: "notes",
      value: "- [ ] Cut a 15s teaser.\n- [ ] Keep captions high contrast.",
    },
  ],
});

registerCapability({
  id: "skill.project.notes.read",
  domain: "skill.project",
  title: "Read project tasks",
  summary: "Read pending or completed tasks on Project info",
  verbs: ["skill"],
  targets: ["project"],
  risk: "safe",
  skill: "project.notes.read",
  schema: z.object({
    skill: z.literal("project.notes.read"),
    status: z.enum(["pending", "completed", "all"]).optional(),
  }),
  constraints: [
    "Always available — no API key",
    "status defaults to pending so completed history is not dumped every turn",
    "Pass status: completed to list finished project tasks, or status: all when both lists are needed",
  ],
  examples: [
    { skill: "project.notes.read", status: "pending" },
    { skill: "project.notes.read", status: "completed" },
  ],
});

registerCapability({
  id: "skill.project.notes.write",
  domain: "skill.project",
  title: "Write project tasks",
  summary: "Add, replace, or clear the Project info task list",
  verbs: ["skill"],
  targets: ["project"],
  risk: "safe",
  skill: "project.notes.write",
  schema: z.object({
    skill: z.literal("project.notes.write"),
    notes: z.string(),
  }),
  constraints: [
    "Always available — no API key",
    "Pass notes: \"\" to clear",
    "Host stores notes as a checklist: - [ ] open, - [x] done",
  ],
  examples: [
    {
      skill: "project.notes.write",
      notes: "- [ ] Open on the product shot. End on the logo.",
    },
  ],
});

registerCapability({
  id: "skill.project.notes.complete",
  domain: "skill.project",
  title: "Complete project tasks",
  summary:
    "Mark Project info checklist items done after applying them",
  verbs: ["skill"],
  targets: ["project"],
  risk: "safe",
  skill: "project.notes.complete",
  schema: z.object({
    skill: z.literal("project.notes.complete"),
    tasks: z.array(z.string()).optional(),
    indexes: z.array(z.number()).optional(),
  }),
  constraints: [
    "Always available — no API key",
    "Call after the open project tasks have been applied",
    "Pass tasks (text) and/or indexes (0-based). Omit both to mark every open project task done",
  ],
  examples: [
    {
      skill: "project.notes.complete",
      tasks: ["Cut a 15s teaser."],
    },
  ],
});
