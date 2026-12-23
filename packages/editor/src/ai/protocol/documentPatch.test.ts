import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defaultAnimatableTransform } from "../../engine/animatable";
import { createEmptyProject } from "../../project/createProject";
import type { Clip, ProjectDocument, Track } from "../../project/types";
import { getEditorStore } from "../../store/editorStore";
import {
  commitMutationBatch,
  createMutationBatch,
} from "../tools/mutationBatch";
import { executeDocumentPatch } from "./documentPatch";
import "../catalog/domains";

function seed(tracks: Track[]): void {
  const base = createEmptyProject();
  const project: ProjectDocument = { ...base, tracks, playheadMs: 0 };
  getEditorStore().setProject(project);
  getEditorStore().setSelectedClipIds(["c1"]);
}

function textClip(): Clip {
  return {
    id: "c1",
    kind: "text",
    startMs: 0,
    durationMs: 3000,
    inMs: 0,
    outMs: 3000,
    transform: defaultAnimatableTransform(),
    text: { content: "Hello", fontSize: 48, color: "#fff", align: "center" },
  };
}

describe("document_patch", () => {
  it("sets text color and transform statically", () => {
    seed([
      {
        id: "text1",
        type: "text",
        locked: false,
        hidden: false,
        clips: [textClip()],
      },
    ]);
    const batch = createMutationBatch();
    const result = executeDocumentPatch(
      {
        ops: [
          {
            op: "set",
            target: "clip",
            clipId: "c1",
            path: "text.color",
            value: "#F3E3C3",
          },
          {
            op: "set",
            target: "clip",
            clipId: "c1",
            path: "transform.x",
            value: 120,
          },
        ],
      },
      batch,
    );
    assert.equal(result.ok, true);
    const clip = batch.tracks[0]!.clips[0]!;
    assert.equal(clip.text?.color, "#F3E3C3");
    assert.equal(clip.transform?.x.staticValue, 120);
    commitMutationBatch(batch);
  });

  it("accepts ops as an opsJson string", () => {
    seed([
      {
        id: "text1",
        type: "text",
        locked: false,
        hidden: false,
        clips: [textClip()],
      },
    ]);
    const batch = createMutationBatch();
    const result = executeDocumentPatch(
      {
        opsJson: JSON.stringify([
          {
            op: "set",
            target: "clip",
            clipId: "c1",
            path: "text.color",
            value: "#112233",
          },
        ]),
      },
      batch,
    );
    assert.equal(result.ok, true, result.summary);
    assert.equal(batch.tracks[0]!.clips[0]!.text?.color, "#112233");
  });

  it("rejects invalid opsJson, missing ops, and ops+opsJson", () => {
    seed([]);
    const errorOf = (input: Record<string, unknown>) =>
      (executeDocumentPatch(input, createMutationBatch()).data as {
        error: string;
      }).error;
    assert.equal(errorOf({ opsJson: "nope" }), "invalid_ops_json");
    assert.equal(errorOf({}), "invalid_ops");
    assert.equal(errorOf({ ops: [], opsJson: "[]" }), "ops_conflict");
  });

  it("sets text.runs and syncs content", () => {
    seed([
      {
        id: "text1",
        type: "text",
        locked: false,
        hidden: false,
        clips: [textClip()],
      },
    ]);
    const batch = createMutationBatch();
    const result = executeDocumentPatch(
      {
        ops: [
          {
            op: "set",
            target: "clip",
            clipId: "c1",
            path: "text.runs",
            value: [
              {
                text: "NEW ",
                style: { fontWeight: 900, highlight: "#facc15", color: "#0f172a" },
              },
              {
                text: "DROP",
                style: {
                  fontWeight: 900,
                  gradient: "linear-gradient(90deg, #f59e0b 0%, #ec4899 100%)",
                },
              },
            ],
          },
        ],
      },
      batch,
    );
    assert.equal(result.ok, true);
    const clip = batch.tracks[0]!.clips[0]!;
    assert.equal(clip.text?.content, "NEW DROP");
    assert.equal(clip.text?.runs?.length, 2);
    assert.equal(clip.text?.runs?.[0]?.style?.highlight, "#facc15");
    assert.match(clip.text?.runs?.[1]?.style?.gradient ?? "", /linear-gradient/);
  });

  it("rejects bundled text template and default style ids", () => {
    seed([
      {
        id: "text1",
        type: "text",
        locked: false,
        hidden: false,
        clips: [textClip()],
      },
    ]);
    const batch = createMutationBatch();
    const result = executeDocumentPatch(
      {
        ops: [
          {
            op: "set",
            target: "clip",
            clipId: "c1",
            path: "text.templateId",
            value: "t001",
          },
          {
            op: "set",
            target: "clip",
            clipId: "c1",
            path: "text.stylePresetId",
            value: "outline-black",
          },
        ],
      },
      batch,
    );
    assert.equal(result.ok, false);
    const failed = (
      result.data as { failed?: { error?: string } } | undefined
    )?.failed;
    assert.equal(failed?.error, "unknown_text_key");
  });

  it("rejects unknown paths with capability hint", () => {
    seed([
      {
        id: "text1",
        type: "text",
        locked: false,
        hidden: false,
        clips: [textClip()],
      },
    ]);
    const batch = createMutationBatch();
    const result = executeDocumentPatch(
      {
        ops: [
          {
            op: "set",
            target: "clip",
            clipId: "c1",
            path: "notAReal.path",
            value: 1,
          },
        ],
      },
      batch,
    );
    assert.equal(result.ok, false);
    assert.match(result.summary, /Unknown path|Unhandled path/i);
  });

  it("sets keyframes via keyframe.set", () => {
    seed([
      {
        id: "text1",
        type: "text",
        locked: false,
        hidden: false,
        clips: [textClip()],
      },
    ]);
    const batch = createMutationBatch();
    // First create a keyed property by setting a keyframe
    const result = executeDocumentPatch(
      {
        ops: [
          {
            op: "keyframe.set",
            target: "clip",
            clipId: "c1",
            animPath: "transform.x",
            timeOffsetMs: 0,
            value: 0,
          },
          {
            op: "keyframe.set",
            target: "clip",
            clipId: "c1",
            animPath: "transform.x",
            timeOffsetMs: 1000,
            value: 200,
          },
        ],
      },
      batch,
    );
    assert.equal(result.ok, true);
    const prop = batch.tracks[0]!.clips[0]!.transform!.x;
    assert.ok(prop);
    assert.equal(prop.keyframes.length, 2);
    assert.equal(prop.keyframes[1]!.value, 200);
  });

  it("normalizes bare-number mask payloads from AI", () => {
    seed([
      {
        id: "v1",
        type: "video",
        locked: false,
        hidden: false,
        clips: [
          {
            id: "c1",
            kind: "video",
            mediaId: "m1",
            startMs: 0,
            durationMs: 3000,
            inMs: 0,
            outMs: 3000,
          },
        ],
      },
    ]);
    const batch = createMutationBatch();
    const result = executeDocumentPatch(
      {
        ops: [
          {
            op: "set",
            target: "clip",
            clipId: "c1",
            path: "masks",
            value: [
              {
                type: "circle",
                invert: false,
                feather: 12,
                position: { x: 10, y: -20 },
                rotationDeg: 15,
                size: { w: 500, h: 400 },
              },
            ],
          },
        ],
      },
      batch,
    );
    assert.equal(result.ok, true);
    const clip = batch.tracks[0]!.clips[0]!;
    assert.equal(clip.masksEnabled, true);
    assert.equal(clip.masks?.length, 1);
    const mask = clip.masks![0]!;
    assert.equal(mask.type, "circle");
    assert.equal(typeof mask.feather, "object");
    assert.equal(mask.feather.staticValue, 12);
    assert.equal(mask.position.x.staticValue, 10);
    assert.equal(mask.position.y.staticValue, -20);
    assert.equal(mask.rotationDeg.staticValue, 15);
    assert.equal(mask.size?.w.staticValue, 500);
    assert.ok(mask.id);
  });

  it("accepts custom mask with points and vertex leaf patches", () => {
    seed([
      {
        id: "v1",
        type: "video",
        locked: false,
        hidden: false,
        clips: [
          {
            id: "c1",
            kind: "video",
            mediaId: "m1",
            startMs: 0,
            durationMs: 3000,
            inMs: 0,
            outMs: 3000,
          },
        ],
      },
    ]);
    const batch = createMutationBatch();
    const create = executeDocumentPatch(
      {
        ops: [
          {
            op: "set",
            target: "clip",
            clipId: "c1",
            path: "masks",
            value: [
              {
                id: "mask_custom_1",
                type: "custom",
                invert: false,
                feather: 0,
                position: { x: 0, y: 0 },
                rotationDeg: 0,
                size: { w: 400, h: 400 },
                points: [
                  { x: -0.5, y: -0.5 },
                  { x: 0.5, y: -0.5 },
                  { x: 0, y: 0.5 },
                ],
              },
            ],
          },
        ],
      },
      batch,
    );
    assert.equal(create.ok, true);
    const mask = batch.tracks[0]!.clips[0]!.masks![0]!;
    assert.equal(mask.type, "custom");
    assert.equal(mask.points?.length, 3);

    const leaf = executeDocumentPatch(
      {
        ops: [
          {
            op: "set",
            target: "clip",
            clipId: "c1",
            path: `masks.${mask.id}.points.0.x`,
            value: -0.25,
          },
        ],
      },
      batch,
    );
    assert.equal(leaf.ok, true);
    assert.equal(
      batch.tracks[0]!.clips[0]!.masks![0]!.points![0]!.x.staticValue,
      -0.25,
    );
  });

  it("patches custom text bubble with points", () => {
    seed([
      {
        id: "text1",
        type: "text",
        locked: false,
        hidden: false,
        clips: [textClip()],
      },
    ]);
    const batch = createMutationBatch();
    const result = executeDocumentPatch(
      {
        ops: [
          {
            op: "set",
            target: "clip",
            clipId: "c1",
            path: "text.bubble",
            value: {
              type: "custom",
              fill: "#ffaa00",
              stroke: "#000000",
              strokeWidth: 3,
              paddingX: 20,
              paddingY: 12,
              points: [
                { x: -0.5, y: -0.4 },
                { x: 0.5, y: -0.4 },
                { x: 0.5, y: 0.4 },
                { x: -0.5, y: 0.4 },
              ],
            },
          },
        ],
      },
      batch,
    );
    assert.equal(result.ok, true);
    const bubble = batch.tracks[0]!.clips[0]!.text?.bubble;
    assert.equal(bubble?.type, "custom");
    assert.equal(bubble?.points?.length, 4);
    assert.equal(bubble?.fill, "#ffaa00");
  });

  it("patches custom text bubble with AI SVG pathD", () => {
    seed([
      {
        id: "text1",
        type: "text",
        locked: false,
        hidden: false,
        clips: [textClip()],
      },
    ]);
    const batch = createMutationBatch();
    const pathD =
      "M-0.45-0.25 C-0.45-0.45 0.45-0.45 0.45-0.25 L0.45 0.3 L0 0.45 L-0.45 0.3 Z";
    const result = executeDocumentPatch(
      {
        ops: [
          {
            op: "set",
            target: "clip",
            clipId: "c1",
            path: "text.bubble",
            value: {
              type: "custom",
              fill: "#fef3c7",
              stroke: "#92400e",
              strokeWidth: 3,
              paddingX: 24,
              paddingY: 14,
              pathD,
            },
          },
        ],
      },
      batch,
    );
    assert.equal(result.ok, true);
    const bubble = batch.tracks[0]!.clips[0]!.text?.bubble;
    assert.equal(bubble?.type, "custom");
    assert.equal(bubble?.pathD, pathD);
    assert.equal(bubble?.fill, "#fef3c7");
  });

  it("patches canvas.params on a canvas clip", () => {
    seed([
      {
        id: "canvas1",
        type: "canvas",
        locked: false,
        hidden: false,
        clips: [
          {
            id: "c1",
            kind: "canvas",
            startMs: 0,
            durationMs: 4000,
            inMs: 0,
            outMs: 4000,
            transform: defaultAnimatableTransform(),
            canvas: {
              name: "HUD",
              category: "HUD",
              presetId: "tactical_hud",
              code: "ctx.fillRect(0,0,1,1);",
              params: {
                text: "LOCK",
                color: "#22d3ee",
                speed: 1,
                intensity: 1,
                scale: 1,
              },
              runtimeError: null,
            },
          },
        ],
      },
    ]);
    const batch = createMutationBatch();
    const result = executeDocumentPatch(
      {
        ops: [
          {
            op: "set",
            target: "clip",
            clipId: "c1",
            path: "canvas.params.color",
            value: "#ff00aa",
          },
          {
            op: "set",
            target: "clip",
            clipId: "c1",
            path: "canvas.params.text",
            value: "ACQUIRE",
          },
        ],
      },
      batch,
    );
    assert.equal(result.ok, true, result.summary);
    const canvas = batch.tracks[0]!.clips[0]!.canvas;
    assert.equal(canvas?.params.color, "#ff00aa");
    assert.equal(canvas?.params.text, "ACQUIRE");
  });

  it("patches one canvas block and keeps the rest", () => {
    const code = `/* @block id="layout" */
utils.block("layout", [], () => ({ pad: 8, barY: 12 }));
/* @endblock */

/* @block id="hud" */
utils.block("hud", ["layout"], (layout) => ({
  draw() {
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, layout.pad, layout.barY);
  },
}));
/* @endblock */

utils.run(["layout", "hud"]);
`;
    seed([
      {
        id: "canvas1",
        type: "canvas",
        locked: false,
        hidden: false,
        clips: [
          {
            id: "c1",
            kind: "canvas",
            startMs: 0,
            durationMs: 4000,
            inMs: 0,
            outMs: 4000,
            transform: defaultAnimatableTransform(),
            canvas: {
              name: "HUD",
              category: "HUD",
              code,
              params: {
                text: "LOCK",
                color: "#22d3ee",
                speed: 1,
                intensity: 1,
                scale: 1,
              },
              runtimeError: null,
            },
          },
        ],
      },
    ]);
    const batch = createMutationBatch();
    const result = executeDocumentPatch(
      {
        ops: [
          {
            op: "set",
            target: "clip",
            clipId: "c1",
            path: "canvas.block.hud",
            value: {
              code: `utils.block("hud", ["layout"], (layout) => ({
  draw() {
    ctx.fillStyle = p.color;
    ctx.fillText("NEW", layout.pad, layout.barY);
  },
}));`,
            },
          },
        ],
      },
      batch,
    );
    assert.equal(result.ok, true, result.summary);
    const next = batch.tracks[0]!.clips[0]!.canvas?.code ?? "";
    assert.match(next, /fillText\("NEW"/);
    assert.match(next, /pad: 8/);
  });

  it("writes media notes on a bin item", () => {
    seed([
      {
        id: "video1",
        type: "video",
        locked: false,
        hidden: false,
        clips: [],
      },
    ]);
    getEditorStore().upsertMediaAsset({
      id: "media_a",
      name: "A.mp4",
      kind: "video",
      path: "media/a.mp4",
      durationMs: 2000,
    });
    const batch = createMutationBatch();
    const result = executeDocumentPatch(
      {
        ops: [
          {
            op: "set",
            target: "media",
            mediaId: "media_a",
            path: "notes",
            value: "Mute original audio. Use as B-roll.",
          },
        ],
      },
      batch,
    );
    assert.equal(result.ok, true, result.summary);
    assert.equal(
      getEditorStore().project.mediaIndex.find((m) => m.id === "media_a")?.notes,
      "- [ ] Mute original audio. Use as B-roll.",
    );
  });

  it("writes project-level tasks on Project info", () => {
    seed([
      {
        id: "video1",
        type: "video",
        locked: false,
        hidden: false,
        clips: [],
      },
    ]);
    const batch = createMutationBatch();
    const result = executeDocumentPatch(
      {
        ops: [
          {
            op: "set",
            target: "project",
            path: "notes",
            value: "Cut a 15s teaser. Keep captions high contrast.",
          },
        ],
      },
      batch,
    );
    assert.equal(result.ok, true, result.summary);
    assert.equal(
      getEditorStore().project.notes,
      "- [ ] Cut a 15s teaser. Keep captions high contrast.",
    );
  });

  it("patches project playhead and selection", () => {
    seed([
      {
        id: "text1",
        type: "text",
        locked: false,
        hidden: false,
        clips: [textClip()],
      },
    ]);
    const batch = createMutationBatch();
    const result = executeDocumentPatch(
      {
        ops: [
          { op: "set", target: "project", path: "playheadMs", value: 2500 },
          {
            op: "set",
            target: "session",
            path: "selection",
            value: ["c1"],
          },
        ],
      },
      batch,
    );
    assert.equal(result.ok, true);
    assert.equal(batch.projectPatch.playheadMs, 2500);
    assert.deepEqual(batch.selectionClipIds, ["c1"]);
    commitMutationBatch(batch);
    assert.equal(getEditorStore().project.playheadMs, 2500);
  });
});
