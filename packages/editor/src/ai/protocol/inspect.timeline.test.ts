import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defaultAnimatableTransform } from "../../engine/animatable";
import { createEmptyProject } from "../../project/createProject";
import type { Clip, ProjectDocument, Track } from "../../project/types";
import { getEditorStore } from "../../store/editorStore";
import { STARTER_THREE_CODE } from "../../three/threeStarter";
import { executeInspect } from "./inspect";

function seed(): void {
  const threeClip: Clip = {
    id: "three_a",
    kind: "three",
    startMs: 0,
    durationMs: 30000,
    inMs: 0,
    outMs: 30000,
    transform: defaultAnimatableTransform(),
    threeAssetId: "rig_kira",
    three: {
      name: "Act",
      code: STARTER_THREE_CODE,
      params: { background: "studio" },
    },
  };
  const audioClip: Clip = {
    id: "aud_a",
    kind: "audio",
    mediaId: "score",
    startMs: 0,
    durationMs: 22022,
    inMs: 0,
    outMs: 22022,
    audio: { fadeInMs: 400, fadeOutMs: 600 },
  };
  const tracks: Track[] = [
    {
      id: "three1",
      type: "three",
      locked: false,
      hidden: false,
      clips: [threeClip],
    },
    {
      id: "audio1",
      type: "audio",
      locked: false,
      hidden: false,
      clips: [audioClip],
    },
  ];
  const base = createEmptyProject();
  const project: ProjectDocument = { ...base, tracks, playheadMs: 0 };
  getEditorStore().setProject(project);
}

describe("inspect timeline", () => {
  it("returns compact clip boundaries and audio fades", async () => {
    seed();
    const result = await executeInspect({ kind: "timeline" });
    assert.equal(result.ok, true, result.summary);
    const data = result.data as {
      tracks: Array<{ clips: Array<Record<string, unknown>> }>;
    };
    const three = data.tracks[0]!.clips[0]!;
    const audio = data.tracks[1]!.clips[0]!;
    assert.equal(three.id, "three_a");
    assert.equal(three.startMs, 0);
    assert.equal(three.durationMs, 30000);
    assert.equal(three.threeAssetId, "rig_kira");
    assert.equal(three.three, undefined);
    assert.deepEqual(audio.audio, {
      volumeDb: 0,
      fadeInMs: 400,
      fadeOutMs: 600,
    });
    assert.ok(JSON.stringify(result.data).length < 5000);
  });

  it("accepts kind=tracks as an alias of timeline", async () => {
    seed();
    const result = await executeInspect({ kind: "tracks" });
    assert.equal(result.ok, true, result.summary);
    const data = result.data as { kind: string; tracks: unknown[] };
    assert.equal(data.kind, "timeline");
    assert.equal(data.tracks.length, 2);
  });

  it("returns audio mix clips and overlaps", async () => {
    seed();
    const result = await executeInspect({ kind: "audioMix" });
    assert.equal(result.ok, true, result.summary);
    const data = result.data as {
      kind: string;
      clipCount: number;
      clips: Array<{ clipId: string }>;
    };
    assert.equal(data.kind, "audioMix");
    assert.equal(data.clipCount, 1);
    assert.equal(data.clips[0]?.clipId, "aud_a");
  });
});
