import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createEmptyProject } from "../../project/createProject";
import type { Clip, ProjectDocument, Track } from "../../project/types";
import { getEditorStore } from "../../store/editorStore";
import {
  commitMutationBatch,
  createMutationBatch,
} from "../tools/mutationBatch";
import { executeTimelineEdit } from "./timelineEdit";
import { inspectConfirmGate } from "../tools/confirmGate";
import "../catalog/domains";

class FakeCanvasContext {
  globalAlpha = 1;
  fillStyle = "";
  save() {}
  restore() {}
  fillRect() {}
}

class FakeOffscreenCanvas {
  width: number;
  height: number;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
  }
  getContext() {
    return new FakeCanvasContext();
  }
}

if (typeof OffscreenCanvas === "undefined") {
  // @ts-expect-error test polyfill for canvas dry-run
  globalThis.OffscreenCanvas = FakeOffscreenCanvas;
}

function seedProject(tracks: Track[]): void {
  const base = createEmptyProject();
  const project: ProjectDocument = {
    ...base,
    tracks,
    playheadMs: 1500,
  };
  getEditorStore().setProject(project);
}

function textClip(partial: Partial<Clip> & { id: string }): Clip {
  return {
    kind: "text",
    startMs: 0,
    durationMs: 3000,
    inMs: 0,
    outMs: 3000,
    text: { content: "Hello", fontSize: 48, color: "#fff", align: "center" },
    ...partial,
  };
}

describe("timeline_edit protocol", () => {
  it("moves, trims, splits, deletes, and inserts text via MutationBatch", async () => {
    const track: Track = {
      id: "text1",
      type: "text",
      locked: false,
      hidden: false,
      clips: [
        textClip({ id: "c1", startMs: 0, durationMs: 4000, outMs: 4000 }),
        textClip({
          id: "c2",
          startMs: 5000,
          durationMs: 2000,
          outMs: 2000,
          text: { content: "Two", fontSize: 36, color: "#fff", align: "center" },
        }),
      ],
    };
    seedProject([track]);

    let batch = createMutationBatch();
    let result = await executeTimelineEdit(
      { action: "move", clipId: "c1", startMs: 1000 },
      batch,
    );
    assert.equal(result.ok, true);
    assert.equal(
      batch.tracks[0]!.clips.find((c) => c.id === "c1")!.startMs,
      1000,
    );
    commitMutationBatch(batch);

    batch = createMutationBatch();
    result = await executeTimelineEdit(
      { action: "trim", clipId: "c1", durationMs: 2000 },
      batch,
    );
    assert.equal(result.ok, true);
    assert.equal(
      batch.tracks[0]!.clips.find((c) => c.id === "c1")!.durationMs,
      2000,
    );
    commitMutationBatch(batch);

    batch = createMutationBatch();
    // c1 is at startMs=1000 duration=2000 after move+trim — split mid-clip.
    result = await executeTimelineEdit(
      { action: "split", clipId: "c1", atMs: 2000 },
      batch,
    );
    assert.equal(result.ok, true, result.summary);
    assert.equal(batch.tracks[0]!.clips.length, 3);
    commitMutationBatch(batch);

    batch = createMutationBatch();
    result = await executeTimelineEdit(
      { action: "delete", clipIds: ["c2"] },
      batch,
    );
    assert.equal(result.ok, true);
    assert.ok(!batch.tracks[0]!.clips.some((c) => c.id === "c2"));
    commitMutationBatch(batch);

    batch = createMutationBatch();
    result = await executeTimelineEdit(
      { action: "insertText", content: "New title", startMs: 9000 },
      batch,
    );
    assert.equal(result.ok, true);
    assert.ok(
      batch.tracks.some((t) =>
        t.clips.some((c) => c.text?.content === "New title"),
      ),
    );

    batch = createMutationBatch();
    result = await executeTimelineEdit(
      {
        action: "insertText",
        startMs: 12_000,
        runs: [
          { text: "Sale ", style: { color: "#fff", fontWeight: 700 } },
          {
            text: "50%",
            style: {
              color: "#facc15",
              fontWeight: 900,
              highlight: "#7c2d12",
            },
          },
        ],
        fontSize: 72,
        strokeWidth: 4,
        strokeColor: "#000",
      },
      batch,
    );
    assert.equal(result.ok, true);
    const inserted = batch.tracks
      .flatMap((t) => t.clips)
      .find((c) => c.text?.content === "Sale 50%");
    assert.ok(inserted);
    assert.equal(inserted!.text?.runs?.length, 2);
    assert.equal(inserted!.text?.fontSize, 72);
    assert.equal(inserted!.text?.strokeWidth, 4);
  });

  it("insertCanvas rejects canvas presets", async () => {
    seedProject([]);
    const batch = createMutationBatch();
    const result = await executeTimelineEdit(
      { action: "insertCanvas", presetId: "tactical_hud", startMs: 500 },
      batch,
    );
    assert.equal(result.ok, false);
    assert.equal(
      (result.data as { error?: string } | undefined)?.error,
      "canvas_presets_not_available",
    );
  });

  it("insertCanvas places code and saves a reusable canvas asset", async () => {
    seedProject([]);
    const batch = createMutationBatch();
    const result = await executeTimelineEdit(
      {
        action: "insertCanvas",
        name: "HUD",
        code: "ctx.save(); ctx.globalAlpha = utils.fade; ctx.fillStyle = p.color; ctx.fillRect(w * 0.1, h * 0.1, w * 0.2, h * 0.08); ctx.restore();",
        startMs: 500,
      },
      batch,
    );
    assert.equal(result.ok, true, result.summary);
    const canvasTrack = batch.tracks.find((t) => t.type === "canvas");
    assert.ok(canvasTrack);
    const clip = canvasTrack!.clips[0]!;
    assert.equal(clip.kind, "canvas");
    assert.equal(clip.startMs, 500);
    assert.ok(clip.canvasAssetId);
    assert.equal(clip.canvas?.name, "HUD");
    const asset = (getEditorStore().project.canvasIndex ?? []).find(
      (c) => c.id === clip.canvasAssetId,
    );
    assert.ok(asset);
  });

  it("insertThree places starter code on a three track", async () => {
    seedProject([]);
    const { STARTER_THREE_CODE } = await import("../../three/threeStarter");
    const batch = createMutationBatch();
    const result = await executeTimelineEdit(
      {
        action: "insertThree",
        name: "Chrono-Core",
        code: STARTER_THREE_CODE,
        background: "transparent",
        startMs: 0,
        durationMs: 8000,
      },
      batch,
    );
    assert.equal(result.ok, true, result.summary);
    const threeTrack = batch.tracks.find((t) => t.type === "three");
    assert.ok(threeTrack);
    const clip = threeTrack!.clips[0]!;
    assert.equal(clip.kind, "three");
    assert.equal(clip.three?.name, "Chrono-Core");
    assert.ok(clip.threeAssetId);
    assert.ok((getEditorStore().project.threeIndex ?? []).some((a) => a.id === clip.threeAssetId));
  });

  it("insertThree reuses a three asset from the media bin", async () => {
    seedProject([]);
    const { starterThreeParams } = await import("../../three/threeProgram");
    getEditorStore().upsertThreeAsset({
      id: "three_core",
      name: "Chrono-Core",
      durationMs: 8000,
      three: starterThreeParams(),
    });
    const batch = createMutationBatch();
    const result = await executeTimelineEdit(
      { action: "insertThree", threeAssetId: "three_core", startMs: 200 },
      batch,
    );
    assert.equal(result.ok, true, result.summary);
    const clip = batch.tracks.flatMap((t) => t.clips).find((c) => c.kind === "three");
    assert.ok(clip);
    assert.equal(clip!.threeAssetId, "three_core");
    assert.equal(clip!.startMs, 200);
  });

  it("insertCanvas reuses a canvas asset from the media bin", async () => {
    seedProject([]);
    getEditorStore().upsertCanvasAsset({
      id: "canvas_hud",
      name: "HUD",
      durationMs: 3000,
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
    const batch = createMutationBatch();
    const result = await executeTimelineEdit(
      { action: "insertCanvas", canvasAssetId: "canvas_hud", startMs: 200 },
      batch,
    );
    assert.equal(result.ok, true, result.summary);
    const clip = batch.tracks.flatMap((t) => t.clips).find((c) => c.kind === "canvas");
    assert.ok(clip);
    assert.equal(clip!.canvasAssetId, "canvas_hud");
    assert.equal(clip!.startMs, 200);
  });

  it("accepts ops as an opsJson string", async () => {
    seedProject([
      {
        id: "text1",
        type: "text",
        locked: false,
        hidden: false,
        clips: [textClip({ id: "c1" })],
      },
    ]);
    const batch = createMutationBatch();
    const result = await executeTimelineEdit(
      {
        opsJson: JSON.stringify([
          { action: "move", clipId: "c1", startMs: 2000 },
          { action: "trim", clipId: "c1", durationMs: 1000 },
        ]),
      },
      batch,
    );
    assert.equal(result.ok, true, result.summary);
    const c1 = batch.tracks[0]!.clips.find((c) => c.id === "c1")!;
    assert.equal(c1.startMs, 2000);
    assert.equal(c1.durationMs, 1000);
  });

  it("rejects invalid opsJson and ops+opsJson together", async () => {
    seedProject([]);
    let result = await executeTimelineEdit(
      { opsJson: "[{ not json" },
      createMutationBatch(),
    );
    assert.equal(result.ok, false);
    assert.equal((result.data as { error: string }).error, "invalid_ops_json");

    result = await executeTimelineEdit(
      { opsJson: JSON.stringify({ action: "move" }) },
      createMutationBatch(),
    );
    assert.equal((result.data as { error: string }).error, "invalid_ops");

    result = await executeTimelineEdit(
      { ops: [{ action: "move" }], opsJson: "[]" },
      createMutationBatch(),
    );
    assert.equal((result.data as { error: string }).error, "ops_conflict");
  });

  describe("insertMedia", () => {
    function seedMedia(): void {
      const base = createEmptyProject();
      getEditorStore().setProject({
        ...base,
        tracks: [],
        playheadMs: 0,
        mediaIndex: [
          {
            id: "sfx1",
            kind: "audio",
            name: "whoosh.wav",
            path: "media/whoosh.wav",
            durationMs: 500,
          },
          {
            id: "img1",
            kind: "image",
            name: "logo.png",
            path: "media/logo.png",
            durationMs: 0,
          },
        ],
      });
    }

    function allClips(tracks: Track[]): Clip[] {
      return tracks.flatMap((t) => t.clips);
    }

    it("places one copy per startMsList entry with volumeDb in one Undo", async () => {
      seedMedia();
      const batch = createMutationBatch();
      const result = await executeTimelineEdit(
        {
          action: "insertMedia",
          mediaId: "sfx1",
          startMsList: [1000, 4000, 9000],
          volumeDb: -12,
        },
        batch,
      );
      assert.equal(result.ok, true, result.summary);
      const clips = allClips(batch.tracks).filter((c) => c.mediaId === "sfx1");
      assert.deepEqual(
        clips.map((c) => c.startMs).sort((a, b) => a - b),
        [1000, 4000, 9000],
      );
      for (const c of clips) {
        assert.equal(c.audio?.volumeDb?.staticValue, -12);
      }

      const data = result.data as Record<string, unknown>;
      assert.equal(data.count, 3);
      assert.equal(typeof data.firstClipId, "string");
      assert.equal(typeof data.lastClipId, "string");
      assert.equal(data.clipIds, undefined);

      commitMutationBatch(batch);
      assert.equal(allClips(getEditorStore().project.tracks).length, 3);
      getEditorStore().undo();
      assert.equal(allClips(getEditorStore().project.tracks).length, 0);
    });

    it("returns every clipId only when returnClipIds is set", async () => {
      seedMedia();
      const result = await executeTimelineEdit(
        {
          action: "insertMedia",
          mediaId: "sfx1",
          loopCount: 4,
          returnClipIds: true,
        },
        createMutationBatch(),
      );
      assert.equal(result.ok, true, result.summary);
      const data = result.data as Record<string, unknown>;
      assert.equal(data.count, 4);
      assert.equal((data.clipIds as string[]).length, 4);
    });

    it("keeps the single-placement result shape", async () => {
      seedMedia();
      const result = await executeTimelineEdit(
        { action: "insertMedia", mediaId: "sfx1", startMs: 200 },
        createMutationBatch(),
      );
      assert.equal(result.ok, true, result.summary);
      const data = result.data as Record<string, unknown>;
      assert.equal(typeof data.clipId, "string");
      assert.equal(typeof data.trackId, "string");
      assert.equal(data.count, undefined);
    });

    it("rejects startMsList with loopCount and volumeDb on images", async () => {
      seedMedia();
      let result = await executeTimelineEdit(
        {
          action: "insertMedia",
          mediaId: "sfx1",
          startMsList: [0, 1000],
          loopCount: 2,
        },
        createMutationBatch(),
      );
      assert.equal(result.ok, false);
      assert.equal((result.data as { error: string }).error, "invalid_args");

      result = await executeTimelineEdit(
        { action: "insertMedia", mediaId: "sfx1", startMsList: [] },
        createMutationBatch(),
      );
      assert.equal(
        (result.data as { error: string }).error,
        "invalid_startMsList",
      );

      result = await executeTimelineEdit(
        { action: "insertMedia", mediaId: "img1", volumeDb: -6 },
        createMutationBatch(),
      );
      assert.equal(
        (result.data as { error: string }).error,
        "volume_not_supported",
      );
    });
  });

  it("confirm gate still fires for multi-delete", () => {
    const tracks: Track[] = [
      {
        id: "t1",
        type: "text",
        locked: false,
        hidden: false,
        clips: [
          textClip({ id: "a" }),
          textClip({ id: "b", startMs: 4000 }),
        ],
      },
    ];
    const plan = inspectConfirmGate(
      [
        {
          id: "1",
          name: "timeline_edit",
          input: { action: "delete", clipIds: ["a", "b"] },
        },
      ],
      tracks,
    );
    assert.ok(plan);
  });

  it("rejects bundled kinetic sticker ids and still inserts vector shapes", async () => {
    const tracks: Track[] = [
      {
        id: "sticker1",
        type: "sticker",
        locked: false,
        hidden: false,
        clips: [],
      },
    ];
    seedProject(tracks);

    const kinetic = await executeTimelineEdit(
      { action: "insertSticker", stickerId: "k001", startMs: 0 },
      createMutationBatch(),
    );
    assert.equal(kinetic.ok, false);
    assert.equal(
      (kinetic.data as { error: string }).error,
      "kinetic_stickers_not_available_to_agents",
    );

    const batch = createMutationBatch();
    const shape = await executeTimelineEdit(
      { action: "insertSticker", stickerId: "shape:star", startMs: 0 },
      batch,
    );
    assert.equal(shape.ok, true, shape.summary);
    const clip = batch.tracks.flatMap((t) => t.clips).find((c) => c.kind === "sticker");
    assert.ok(clip);
    assert.equal(clip!.stickerId, "shape");
  });
});
