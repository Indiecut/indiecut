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
    assert.ok(names.includes("import_media"));
    assert.ok(names.includes("capture_frame"));
    assert.ok(names.includes("capture_storyboard"));
    assert.ok(names.includes("render_preview"));
  });

  it("does not expose the bundled sticker catalog", () => {
    const inspect = getMcpToolDefinitions().find((d) => d.name === "inspect");
    assert.ok(inspect);
    const kind = (inspect.inputSchema.properties as { kind?: { enum?: string[] } })
      .kind;
    assert.ok(kind?.enum);
    assert.ok(!kind!.enum!.includes("stickers"));
    assert.doesNotMatch(inspect.description, /stickers/i);
  });

  it("rejects inspect kind=stickers", async () => {
    const result = await dispatchMcpTool("inspect", { kind: "stickers" });
    assert.equal(result.isError, true);
    const text = result.content[0];
    assert.equal(text?.type, "text");
    if (text?.type === "text") {
      const payload = JSON.parse(text.text) as {
        data?: { error?: string; allowed?: string[] };
      };
      assert.equal(payload.data?.error, "unknown_kind");
      assert.ok(!payload.data?.allowed?.includes("stickers"));
    }
  });

  it("exposes asSticker on skill_run for AI cutouts", () => {
    const skillRun = getMcpToolDefinitions().find((d) => d.name === "skill_run");
    assert.ok(skillRun);
    const props = skillRun.inputSchema.properties as Record<string, unknown>;
    assert.ok(props.asSticker);
    assert.match(skillRun.description, /asSticker/);
  });

  it("exposes sticker pack fields on skill_run", () => {
    const skillRun = getMcpToolDefinitions().find((d) => d.name === "skill_run");
    assert.ok(skillRun);
    const props = skillRun.inputSchema.properties as Record<string, unknown>;
    assert.ok(props.items);
    assert.ok(props.mode);
    assert.match(skillRun.description, /generateStickerPack/);
    assert.match(skillRun.description, /media/);
    assert.match(skillRun.description, /insertMedia/);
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

  it("patches via document_patch opsJson with one undo entry", async () => {
    seed();
    const beforeUndo = getEditorStore().history.undoStack.length;
    const result = await dispatchMcpTool("document_patch", {
      opsJson: JSON.stringify([
        {
          op: "set",
          target: "clip",
          clipId: "c1",
          path: "transform.y",
          value: 25,
        },
      ]),
    });
    assert.equal(result.isError, undefined);
    const live = getEditorStore().project.tracks[0]!.clips[0]!;
    assert.equal(live.transform?.y.staticValue, 25);
    assert.equal(
      getEditorStore().history.undoStack.length,
      beforeUndo + 1,
    );
  });

  it("announces opsJson, insertMedia options, and storyboard timesMs", () => {
    const defs = getMcpToolDefinitions();
    const props = (name: string) =>
      defs.find((d) => d.name === name)!.inputSchema.properties as Record<
        string,
        unknown
      >;
    assert.ok(props("document_patch").opsJson);
    assert.ok(props("document_patch").opsFile);
    const timeline = props("timeline_edit");
    assert.ok(timeline.opsJson);
    assert.ok(timeline.opsFile);
    const inspect = props("inspect");
    const kind = (inspect.kind as { enum?: string[] }).enum ?? [];
    assert.ok(kind.includes("timeline"));
    assert.ok(kind.includes("audioMix"));
    assert.ok(timeline.startMsList);
    assert.ok(timeline.volumeDb);
    assert.ok(timeline.returnClipIds);
    const storyboard = defs.find((d) => d.name === "capture_storyboard")!;
    assert.ok((storyboard.inputSchema.properties as Record<string, unknown>).timesMs);
    assert.equal(
      (storyboard.inputSchema as { required?: string[] }).required,
      undefined,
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
