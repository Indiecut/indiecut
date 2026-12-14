import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createEmptyProject } from "../project/createProject";
import type { MediaAssetRef, ProjectDocument } from "../project/types";
import { getEditorStore } from "../store/editorStore";
import { addBinIdsToTimeline, addMediaIdsToTimeline } from "./addToTimeline";
import { addCanvasAssetToTimeline } from "./addCanvasToTimeline";

function seed(media: MediaAssetRef[]): void {
  const base = createEmptyProject();
  const project: ProjectDocument = {
    ...base,
    playheadMs: 1000,
    mediaIndex: media,
    tracks: [
      {
        id: "video1",
        type: "video",
        locked: false,
        hidden: false,
        clips: [],
      },
    ],
  };
  getEditorStore().setProject(project);
  getEditorStore().setMagnetEnabled(false);
}

describe("addMediaIdsToTimeline", () => {
  it("places selected assets back-to-back from the playhead", () => {
    seed([
      {
        id: "a",
        name: "A.mp4",
        kind: "video",
        path: "media/a.mp4",
        durationMs: 2000,
      },
      {
        id: "b",
        name: "B.mp4",
        kind: "video",
        path: "media/b.mp4",
        durationMs: 1500,
      },
    ]);
    const placed = addMediaIdsToTimeline(["a", "b"]);
    assert.equal(placed, 2);
    const clips = getEditorStore().project.tracks.flatMap((t) => t.clips);
    assert.equal(clips.length, 2);
    const first = clips.find((c) => c.mediaId === "a");
    const second = clips.find((c) => c.mediaId === "b");
    assert.ok(first && second);
    assert.equal(first!.startMs, 1000);
    assert.equal(second!.startMs, first!.startMs + first!.durationMs);
  });
});

describe("canvas bin assets", () => {
  it("places a canvas library asset like a media item", () => {
    seed([]);
    getEditorStore().upsertCanvasAsset({
      id: "canvas_hud",
      name: "HUD",
      durationMs: 2500,
      canvas: {
        name: "HUD",
        code: "ctx.fillRect(0,0,8,8);",
        params: {
          text: "",
          color: "#22d3ee",
          speed: 1,
          intensity: 1,
          scale: 1,
        },
        runtimeError: null,
      },
    });
    const clip = addCanvasAssetToTimeline("canvas_hud");
    assert.ok(clip);
    assert.equal(clip!.kind, "canvas");
    assert.equal(clip!.canvasAssetId, "canvas_hud");
    assert.equal(clip!.durationMs, 2500);
  });

  it("adds mixed media and canvas selections back-to-back", () => {
    seed([
      {
        id: "a",
        name: "A.mp4",
        kind: "video",
        path: "media/a.mp4",
        durationMs: 2000,
      },
    ]);
    getEditorStore().upsertCanvasAsset({
      id: "canvas_hud",
      name: "HUD",
      durationMs: 1500,
      canvas: {
        name: "HUD",
        code: "ctx.fillRect(0,0,8,8);",
        params: {
          text: "",
          color: "#22d3ee",
          speed: 1,
          intensity: 1,
          scale: 1,
        },
        runtimeError: null,
      },
    });
    const placed = addBinIdsToTimeline(["a", "canvas_hud"]);
    assert.equal(placed, 2);
    const clips = getEditorStore().project.tracks.flatMap((t) => t.clips);
    assert.equal(clips.length, 2);
    const mediaClip = clips.find((c) => c.mediaId === "a");
    const canvasClip = clips.find((c) => c.canvasAssetId === "canvas_hud");
    assert.ok(mediaClip && canvasClip);
    assert.equal(mediaClip!.startMs, 1000);
    assert.equal(canvasClip!.startMs, mediaClip!.startMs + mediaClip!.durationMs);
  });
});
