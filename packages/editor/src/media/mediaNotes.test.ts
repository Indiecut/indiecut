import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createEmptyProject } from "../project/createProject";
import type { ProjectDocument } from "../project/types";
import { getEditorStore } from "../store/editorStore";
import { executeSkillRun } from "../ai/protocol/skillRun";
import { createMutationBatch } from "../ai/tools/mutationBatch";
import { executeInspect } from "../ai/protocol/inspect";
import {
  readMediaNotes,
  writeMediaNotes,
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
  it("writes and reads notes on a media item", () => {
    seed();
    const written = writeMediaNotes(
      "media_a",
      "Hero shot. Keep the laugh at 4s.",
    );
    assert.equal(written.ok, true);
    const read = readMediaNotes("media_a");
    assert.equal(read.ok, true);
    if (!read.ok) return;
    assert.equal(read.items[0]?.notes, "Hero shot. Keep the laugh at 4s.");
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
    const read = await executeSkillRun(
      { skill: "media.notes.read", mediaId: "media_a" },
      batch,
    );
    assert.equal(read.ok, true, read.summary);
    const inspect = await executeInspect({ kind: "media" });
    assert.equal(inspect.ok, true);
    const media = (
      inspect.data as { media?: Array<{ id: string; notes?: string }> }
    ).media;
    assert.equal(
      media?.find((m) => m.id === "media_a")?.notes,
      "Use as intro. Fade in 400ms.",
    );
  });
});
