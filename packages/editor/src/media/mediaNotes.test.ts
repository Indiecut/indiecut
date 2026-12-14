import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createEmptyProject } from "../project/createProject";
import type { ProjectDocument } from "../project/types";
import { getEditorStore } from "../store/editorStore";
import { executeSkillRun } from "../ai/protocol/skillRun";
import { createMutationBatch } from "../ai/tools/mutationBatch";
import { executeInspect } from "../ai/protocol/inspect";
import { parseProjectJson, serializeProject } from "../project/persistence";
import { restoreProjectEditSnapshot } from "../ai/tools/snapshots";
import {
  completeMediaNoteTasks,
  completeProjectNoteTasks,
  parseMediaNoteTasks,
  readMediaNotes,
  readProjectNotes,
  writeMediaNotes,
  writeProjectNotes,
} from "./mediaNotes";

function seed(): void {
  const base = createEmptyProject();
  const project: ProjectDocument = {
    ...base,
    mediaIndex: [
      {
        id: "media_a",
        name: "A.mp4",
        kind: "video",
        path: "media/a.mp4",
        durationMs: 2000,
      },
    ],
  };
  getEditorStore().setProject(project);
}

describe("media notes", () => {
  it("parses freeform notes and checklists into tasks", () => {
    assert.deepEqual(
      parseMediaNoteTasks("Hero shot. Keep the laugh at 4s."),
      [{ index: 0, text: "Hero shot. Keep the laugh at 4s.", done: false }],
    );
    assert.deepEqual(
      parseMediaNoteTasks(
        "- [ ] Mute original audio\n- [x] Use as B-roll\nTrim to smile",
      ),
      [
        { index: 0, text: "Mute original audio", done: false },
        { index: 1, text: "Use as B-roll", done: true },
        { index: 2, text: "Trim to smile", done: false },
      ],
    );
  });

  it("writes notes as a checklist and reads open/done tasks", () => {
    seed();
    const written = writeMediaNotes(
      "media_a",
      "Hero shot. Keep the laugh at 4s.\nMute original audio.",
    );
    assert.equal(written.ok, true);
    if (!written.ok) return;
    assert.equal(
      written.item.notes,
      "- [ ] Hero shot. Keep the laugh at 4s.\n- [ ] Mute original audio.",
    );
    assert.deepEqual(written.item.openTasks, [
      "Hero shot. Keep the laugh at 4s.",
      "Mute original audio.",
    ]);
    const read = readMediaNotes("media_a");
    assert.equal(read.ok, true);
    if (!read.ok) return;
    assert.equal(read.status, "pending");
    assert.deepEqual(read.items[0]?.openTasks, [
      "Hero shot. Keep the laugh at 4s.",
      "Mute original audio.",
    ]);
    assert.deepEqual(read.items[0]?.doneTasks, []);
  });

  it("marks completed tasks done so later reads skip them", () => {
    seed();
    writeMediaNotes(
      "media_a",
      "- [ ] Mute original audio\n- [ ] Use as B-roll",
    );
    const completed = completeMediaNoteTasks("media_a", {
      tasks: ["Mute original audio"],
    });
    assert.equal(completed.ok, true);
    if (!completed.ok) return;
    assert.deepEqual(completed.completed, ["Mute original audio"]);
    assert.deepEqual(completed.openTasks, ["Use as B-roll"]);
    const pending = readMediaNotes("media_a", { status: "pending" });
    assert.equal(pending.ok, true);
    if (!pending.ok) return;
    assert.deepEqual(pending.items[0]?.openTasks, ["Use as B-roll"]);
    assert.deepEqual(pending.items[0]?.doneTasks, []);
    const completedOnly = readMediaNotes("media_a", { status: "completed" });
    assert.equal(completedOnly.ok, true);
    if (!completedOnly.ok) return;
    assert.deepEqual(completedOnly.items[0]?.doneTasks, ["Mute original audio"]);
    assert.deepEqual(completedOnly.items[0]?.openTasks, []);
  });

  it("exposes notes through skill_run and inspect", async () => {
    seed();
    const batch = createMutationBatch();
    const write = await executeSkillRun(
      {
        skill: "media.notes.write",
        mediaId: "media_a",
        notes: "Use as intro. Fade in 400ms.",
      },
      batch,
    );
    assert.equal(write.ok, true, write.summary);
    const complete = await executeSkillRun(
      {
        skill: "media.notes.complete",
        mediaId: "media_a",
      },
      batch,
    );
    assert.equal(complete.ok, true, complete.summary);
    const pending = await executeSkillRun(
      { skill: "media.notes.read", mediaId: "media_a", status: "pending" },
      batch,
    );
    assert.equal(pending.ok, true, pending.summary);
    const pendingItems = (
      pending.data as { items?: Array<{ openTasks?: string[]; doneTasks?: string[] }> }
    ).items;
    assert.deepEqual(pendingItems?.[0]?.openTasks, []);
    assert.deepEqual(pendingItems?.[0]?.doneTasks, []);
    const done = await executeSkillRun(
      { skill: "media.notes.read", mediaId: "media_a", status: "completed" },
      batch,
    );
    assert.equal(done.ok, true, done.summary);
    const doneItems = (
      done.data as { items?: Array<{ openTasks?: string[]; doneTasks?: string[] }> }
    ).items;
    assert.deepEqual(doneItems?.[0]?.openTasks, []);
    assert.deepEqual(doneItems?.[0]?.doneTasks, ["Use as intro. Fade in 400ms."]);
    const inspect = await executeInspect({ kind: "media" });
    assert.equal(inspect.ok, true);
    const media = (
      inspect.data as {
        media?: Array<{
          id: string;
          openTasks?: string[];
          openCount?: number;
          doneCount?: number;
          doneTasks?: string[];
        }>;
      }
    ).media;
    const row = media?.find((m) => m.id === "media_a");
    assert.deepEqual(row?.openTasks, []);
    assert.equal(row?.openCount, 0);
    assert.equal(row?.doneCount, 1);
    assert.equal(row?.doneTasks, undefined);
  });
});

describe("project notes", () => {
  it("writes, reads pending/completed, and persists project tasks", () => {
    seed();
    const written = writeProjectNotes(
      "Cut a 15s teaser.\nKeep captions high contrast.",
    );
    assert.equal(
      written.item.notes,
      "- [ ] Cut a 15s teaser.\n- [ ] Keep captions high contrast.",
    );
    assert.deepEqual(written.item.openTasks, [
      "Cut a 15s teaser.",
      "Keep captions high contrast.",
    ]);
    const pending = readProjectNotes({ status: "pending" });
    assert.equal(pending.status, "pending");
    assert.deepEqual(pending.item.openTasks, [
      "Cut a 15s teaser.",
      "Keep captions high contrast.",
    ]);
    const completed = completeProjectNoteTasks({
      tasks: ["Cut a 15s teaser."],
    });
    assert.equal(completed.ok, true);
    if (!completed.ok) return;
    assert.deepEqual(completed.completed, ["Cut a 15s teaser."]);
    assert.deepEqual(completed.openTasks, ["Keep captions high contrast."]);
    const done = readProjectNotes({ status: "completed" });
    assert.deepEqual(done.item.doneTasks, ["Cut a 15s teaser."]);
    assert.deepEqual(done.item.openTasks, []);
    const loaded = parseProjectJson(
      serializeProject(getEditorStore().project),
    );
    assert.equal(
      loaded.notes,
      "- [x] Cut a 15s teaser.\n- [ ] Keep captions high contrast.",
    );
  });

  it("exposes project tasks through skill_run, inspect, and document_patch", async () => {
    seed();
    const batch = createMutationBatch();
    const write = await executeSkillRun(
      {
        skill: "project.notes.write",
        notes: "Open on the product shot. End on the logo.",
      },
      batch,
    );
    assert.equal(write.ok, true, write.summary);
    const inspect = await executeInspect({ kind: "project" });
    assert.equal(inspect.ok, true);
    const project = inspect.data as {
      notes?: string;
      openTasks?: string[];
      openCount?: number;
      doneCount?: number;
      doneTasks?: string[];
    };
    assert.deepEqual(project.openTasks, [
      "Open on the product shot. End on the logo.",
    ]);
    assert.equal(project.openCount, 1);
    assert.equal(project.doneCount, 0);
    assert.equal(project.doneTasks, undefined);
    assert.match(String(project.notes), /Open on the product shot/);

    const complete = await executeSkillRun(
      { skill: "project.notes.complete" },
      batch,
    );
    assert.equal(complete.ok, true, complete.summary);
    const after = await executeInspect({ kind: "project" });
    const afterProject = after.data as {
      openTasks?: string[];
      openCount?: number;
      doneCount?: number;
    };
    assert.deepEqual(afterProject.openTasks, []);
    assert.equal(afterProject.openCount, 0);
    assert.equal(afterProject.doneCount, 1);

    const { executeDocumentPatch } = await import("../ai/protocol/documentPatch");
    const patched = executeDocumentPatch(
      {
        ops: [
          {
            op: "set",
            target: "project",
            path: "notes",
            value: "Keep the logo end card on screen for 2s.",
          },
        ],
      },
      batch,
    );
    assert.equal(patched.ok, true, patched.summary);
    assert.equal(
      getEditorStore().project.notes,
      "- [ ] Keep the logo end card on screen for 2s.",
    );
  });

  it("restores project notes from an Action Card snapshot", () => {
    seed();
    writeProjectNotes("- [ ] Original project task.");
    const batch = createMutationBatch();
    writeProjectNotes("- [ ] Replacement project task.");
    restoreProjectEditSnapshot(batch.before, "restore");
    assert.equal(
      getEditorStore().project.notes,
      "- [ ] Original project task.",
    );
  });
});
