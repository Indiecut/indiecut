import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createEmptyProject } from "../project/createProject";
import type { Clip } from "../project/types";
import { defaultAnimatableTransform } from "../engine/animatable";
import { ensureProjectCanvasLibrary } from "./canvasLibrary";

function canvasClip(partial: Partial<Clip> & { id: string }): Clip {
  return {
    kind: "canvas",
    startMs: 0,
    durationMs: 4000,
    inMs: 0,
    outMs: 4000,
    transform: defaultAnimatableTransform(),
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
    ...partial,
  };
}

describe("ensureProjectCanvasLibrary", () => {
  it("hydrates bin assets from existing timeline canvas clips", () => {
    const project = createEmptyProject();
    project.tracks.push({
      id: "canvas1",
      type: "canvas",
      locked: false,
      hidden: false,
      clips: [canvasClip({ id: "c1" })],
    });
    const next = ensureProjectCanvasLibrary(project);
    assert.equal(next.canvasIndex.length, 1);
    assert.equal(next.tracks.at(-1)?.clips[0]?.canvasAssetId, next.canvasIndex[0]?.id);
    assert.equal(next.canvasIndex[0]?.name, "HUD");
  });

  it("keeps an existing library asset when a clip already references it", () => {
    const project = createEmptyProject();
    project.canvasIndex = [
      {
        id: "canvas_keep",
        name: "Keep",
        durationMs: 4000,
        favorite: true,
        canvas: {
          name: "Keep",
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
      },
    ];
    project.tracks.push({
      id: "canvas1",
      type: "canvas",
      locked: false,
      hidden: false,
      clips: [canvasClip({ id: "c1", canvasAssetId: "canvas_keep" })],
    });
    const next = ensureProjectCanvasLibrary(project);
    assert.equal(next.canvasIndex.length, 1);
    assert.equal(next.canvasIndex[0]?.id, "canvas_keep");
    assert.equal(next.canvasIndex[0]?.favorite, true);
  });
});
