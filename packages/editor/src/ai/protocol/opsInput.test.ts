import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setPlatform, type IndieCutBridge } from "@indiecut/platform";
import { createEmptyProject } from "../../project/createProject";
import { getEditorStore } from "../../store/editorStore";
import { createMutationBatch } from "../tools/mutationBatch";
import { executeDocumentPatchAsync } from "./documentPatch";
import { hasOpsInput, resolveOpsInput, resolveOpsInputAsync } from "./opsInput";
import { executeTimelineEdit } from "./timelineEdit";

function installReadMock(files: Map<string, string>): void {
  setPlatform({
    version: "test",
    dialog: {} as IndieCutBridge["dialog"],
    exportStream: {} as IndieCutBridge["exportStream"],
    shell: {} as IndieCutBridge["shell"],
    getPathForFile: () => "",
    fs: {
      ensureProjectLayout: async () => {},
      readProjectJson: async () => "{}",
      writeProjectJson: async () => {},
      pathExists: async (targetPath: string) => files.has(targetPath),
      copyFile: async (src: string) => src,
      readFile: async (filePath: string) => {
        const text = files.get(filePath);
        if (text == null) throw new Error(`missing ${filePath}`);
        return new TextEncoder().encode(text);
      },
      unlink: async () => ({ ok: true }),
      removeDirectory: async () => ({ ok: true }),
      writeFile: async (filePath: string) => filePath,
      writeProjectFile: async (_projectPath, relativePath) => relativePath,
      listProjectDir: async () => [],
    },
  } as IndieCutBridge);
}

describe("opsFile", () => {
  it("treats opsFile as a batch input", () => {
    assert.equal(hasOpsInput({ opsFile: "/tmp/ops.json" }), true);
  });

  it("rejects opsFile on the sync resolver", () => {
    const result = resolveOpsInput({ opsFile: "/tmp/ops.json" });
    assert.equal(Array.isArray(result), false);
    assert.equal((result as { data: { error: string } }).data.error, "ops_file_async");
  });

  it("reads a JSON ops array from opsFile", async () => {
    const files = new Map<string, string>([
      ["/tmp/ops.json", JSON.stringify([{ op: "set", path: "title" }])],
    ]);
    installReadMock(files);
    const result = await resolveOpsInputAsync({ opsFile: "/tmp/ops.json" });
    assert.ok(Array.isArray(result));
    assert.equal((result as unknown[]).length, 1);
  });

  it("reads { ops } objects from opsFile", async () => {
    const files = new Map<string, string>([
      [
        "/tmp/indiecut-ops-proj/ops.json",
        JSON.stringify({ ops: [{ action: "move", clipId: "c1", startMs: 10 }] }),
      ],
    ]);
    installReadMock(files);
    getEditorStore().setProject(
      createEmptyProject({ projectPath: "/tmp/indiecut-ops-proj" }),
    );
    const result = await resolveOpsInputAsync({ opsFile: "ops.json" });
    assert.ok(Array.isArray(result));
    assert.equal((result as Array<{ action: string }>)[0]?.action, "move");
  });

  it("applies document_patch opsFile", async () => {
    const files = new Map<string, string>([
      [
        "/tmp/patch-ops.json",
        JSON.stringify([
          {
            op: "set",
            target: "project",
            path: "playheadMs",
            value: 1800,
          },
        ]),
      ],
    ]);
    installReadMock(files);
    getEditorStore().setProject(createEmptyProject());
    const batch = createMutationBatch();
    const result = await executeDocumentPatchAsync(
      { opsFile: "/tmp/patch-ops.json" },
      batch,
    );
    assert.equal(result.ok, true, result.summary);
    assert.equal(batch.projectPatch.playheadMs, 1800);
  });

  it("applies timeline_edit opsFile", async () => {
    const files = new Map<string, string>([
      [
        "/tmp/timeline-ops.json",
        JSON.stringify([{ action: "addTrack", trackType: "text" }]),
      ],
    ]);
    installReadMock(files);
    getEditorStore().setProject(createEmptyProject());
    const batch = createMutationBatch();
    const result = await executeTimelineEdit(
      { opsFile: "/tmp/timeline-ops.json" },
      batch,
    );
    assert.equal(result.ok, true, result.summary);
    assert.ok(batch.tracks.some((t) => t.type === "text"));
  });
});
