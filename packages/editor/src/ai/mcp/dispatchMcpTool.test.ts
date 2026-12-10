import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { createEmptyProject } from "../../project/createProject";
import type { Clip, ProjectDocument, Track } from "../../project/types";
import { getEditorStore } from "../../store/editorStore";
import "../catalog/domains";
import {
  interruptMcpControl,
  MCP_USER_INTERRUPTED_MESSAGE,
  resetMcpControlForTests,
} from "./mcpControl";
import { dispatchMcpTool, getMcpToolDefinitions } from "./mcpTools";

function seed(): void {
  const clip: Clip = {
    id: "c1",
    kind: "text",
    startMs: 0,
    durationMs: 3000,
    inMs: 0,
    outMs: 3000,
    text: { content: "Hi", fontSize: 40, color: "#fff", align: "center" },
  };
  const track: Track = {
    id: "text1",
    type: "text",
    locked: false,
    hidden: false,
    clips: [clip],
  };
  const base = createEmptyProject();
  const project: ProjectDocument = { ...base, tracks: [track] };
  getEditorStore().setProject(project);
  getEditorStore().setSelectedClipIds(["c1"]);
  getEditorStore().setExportPhase("settings");
  getEditorStore().setScrubbing(false);
  getEditorStore().setTimelineGestureActive(false);
  resetMcpControlForTests();
}

describe("dispatchMcpTool", () => {
  beforeEach(() => {
    seed();
  });

  it("lists protocol + vision tools", () => {
    const defs = getMcpToolDefinitions();
    const names = defs.map((d) => d.name);
    assert.ok(names.includes("inspect"));
    assert.ok(names.includes("timeline_edit"));
    assert.ok(names.includes("document_patch"));
    assert.ok(names.includes("capture_frame"));
    assert.ok(names.includes("capture_storyboard"));
  });

  it("exposes asSticker on skill_run for AI cutouts", () => {
    const skillRun = getMcpToolDefinitions().find((d) => d.name === "skill_run");
    assert.ok(skillRun);
    const props = skillRun.inputSchema.properties as Record<string, unknown>;
    assert.ok(props.asSticker);
    assert.match(skillRun.description, /asSticker/);
  });

  it("patches via document_patch with one undo entry", async () => {
    seed();
    const beforeUndo = getEditorStore().history.undoStack.length;
    const result = await dispatchMcpTool("document_patch", {
      ops: [
        {
          op: "set",
          target: "clip",
          clipId: "c1",
          path: "transform.y",
          value: -40,
        },
      ],
    });
    assert.equal(result.isError, undefined);
    const live = getEditorStore().project.tracks[0]!.clips[0]!;
    assert.equal(live.transform?.y.staticValue, -40);
    assert.equal(
      getEditorStore().history.undoStack.length,
      beforeUndo + 1,
    );
  });

  it("returns actionable error for unknown tool", async () => {
    seed();
    const result = await dispatchMcpTool("split_clip", {});
    assert.equal(result.isError, true);
    const text = result.content[0];
    assert.equal(text?.type, "text");
    if (text?.type === "text") {
      assert.match(text.text, /Unknown tool/);
    }
  });

  it("blocks mutations while exporting", async () => {
    getEditorStore().setExportPhase("exporting");
    const result = await dispatchMcpTool("timeline_edit", {
      action: "delete",
      clipId: "c1",
    });
    assert.equal(result.isError, true);
    const text = result.content[0];
    assert.equal(text?.type, "text");
    if (text?.type === "text") {
      assert.match(text.text, /exporting/i);
    }
  });

  it("does not block while scrubbing alone", async () => {
    getEditorStore().setScrubbing(true);
    const result = await dispatchMcpTool("inspect", { kind: "selection" });
    assert.equal(result.isError, undefined);
    assert.equal(getEditorStore().mcpControlActive, false);
  });

  it("blocks after user interrupt while gesturing", async () => {
    // Simulate agent holding control, then user gesture interrupt.
    getEditorStore().setMcpControlActive(true);
    getEditorStore().setTimelineGestureActive(true);
    interruptMcpControl();
    const result = await dispatchMcpTool("inspect", { kind: "selection" });
    assert.equal(result.isError, true);
    const text = result.content[0];
    assert.equal(text?.type, "text");
    if (text?.type === "text") {
      assert.equal(text.text, MCP_USER_INTERRUPTED_MESSAGE);
    }
  });
});
