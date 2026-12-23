import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compileThreeCode, compileAndDryRunThree } from "./compileThreeCode";
import { applyThreeBlockPatch, lintThreeBlocks } from "./threeBlocks";
import { collectThreeMediaIds } from "./threeMedia";
import {
  isLegacyThreeJson,
  OLD_THREE_JSON_ERROR,
  starterThreeParams,
} from "./threeProgram";
import { STARTER_THREE_CODE } from "./threeStarter";
import { cloneThreeModel } from "./threeAssets";
import {
  getLastThreeRuntimeError,
  rasterizeThreeOverlay,
  threeLayerToSource,
} from "./threeLayerSource";
import { threeRasterSize } from "./rasterizeThreeProgram";
import { parseProjectJson, serializeProject } from "../project/persistence";
import { createEmptyProject } from "../project/createProject";
import { placeThreeOnTracks } from "../media/addThreeToTimeline";

describe("blocked Three.js programs", () => {
  it("lints and compiles the starter program", () => {
    assert.equal(lintThreeBlocks(STARTER_THREE_CODE), null);
    const compiled = compileThreeCode(STARTER_THREE_CODE);
    assert.equal(compiled instanceof Error, false);
    const dry = compileAndDryRunThree(STARTER_THREE_CODE);
    assert.equal(dry.ok, true, dry.ok ? "" : dry.error);
  });

  it("patches one block without rewriting the rest", () => {
    const patched = applyThreeBlockPatch(STARTER_THREE_CODE, {
      blockId: "vars",
      code: `utils.block("vars", [], () => ({
  sky: "#112233",
  fogDensity: 0.02,
  core: "#38bdf8",
  gold: "#e6b86a",
  chrome: "#151a26",
  silver: "#d8e2f0",
  keyIntensity: 1.4,
  rimA: "#38bdf8",
  rimB: "#d946ef",
}));`,
    });
    assert.equal(patched.ok, true, patched.ok ? "" : patched.error);
    if (!patched.ok) return;
    assert.match(patched.code, /#112233/);
    assert.match(patched.code, /id="hero"/);
    assert.equal(compileThreeCode(patched.code) instanceof Error, false);
  });

  it("collects getImage and getModel media ids", () => {
    const ids = collectThreeMediaIds(
      `utils.getImage("media_tile"); utils.getModel("media_hero");`,
      { mediaId: "media_bg", modelId: "media_prop" },
    );
    assert.deepEqual(ids.sort(), [
      "media_bg",
      "media_hero",
      "media_prop",
      "media_tile",
    ]);
  });

  it("returns null for a missing model id", () => {
    assert.equal(cloneThreeModel("media_missing"), null);
  });

  it("treats old JSON scenes as an error stub", () => {
    const raw = {
      name: "Chrono-Core",
      presetId: "chrono_core",
      background: "transparent",
      camera: { fov: 42, keyframes: [] },
      lights: [],
      objects: [],
    };
    assert.equal(isLegacyThreeJson(raw), true);
    const project = createEmptyProject();
    const placed = placeThreeOnTracks({
      tracks: project.tracks,
      three: starterThreeParams(),
      playheadMs: 0,
      magnetEnabled: false,
      pxPerSec: 80,
    });
    assert.ok(placed);
    const saved = serializeProject({
      ...project,
      tracks: placed!.tracks,
    });
    const parsed = parseProjectJson(saved);
    const clip = parsed.tracks.flatMap((t) => t.clips).find((c) => c.kind === "three");
    assert.ok(clip?.three?.code.includes("@block id=\"vars\""));

    const legacy = parseProjectJson(
      JSON.stringify({
        ...JSON.parse(saved),
        tracks: [
          {
            id: "three_old",
            type: "three",
            locked: false,
            hidden: false,
            clips: [
              {
                id: "old1",
                kind: "three",
                startMs: 0,
                durationMs: 4000,
                inMs: 0,
                outMs: 4000,
                three: raw,
              },
            ],
          },
        ],
      }),
    );
    const old = legacy.tracks[0]!.clips[0]!;
    assert.equal(old.three?.code, "");
    assert.equal(old.three?.runtimeError, OLD_THREE_JSON_ERROR);
    const raster = rasterizeThreeOverlay({
      params: old.three!,
      width: 64,
      height: 36,
      localMs: 0,
      durationMs: 1000,
    });
    assert.equal(raster, null);
    assert.equal(getLastThreeRuntimeError(), OLD_THREE_JSON_ERROR);
  });

  it("rasters the same starter frame for the same seek time", () => {
    const params = starterThreeParams();
    const a = rasterizeThreeOverlay({
      params,
      width: 64,
      height: 36,
      localMs: 1200,
      durationMs: 4000,
    });
    if (!a) return;
    const b = rasterizeThreeOverlay({
      params,
      width: 64,
      height: 36,
      localMs: 2400,
      durationMs: 4000,
    });
    const again = rasterizeThreeOverlay({
      params,
      width: 64,
      height: 36,
      localMs: 1200,
      durationMs: 4000,
    });
    assert.ok(b);
    assert.ok(again);
    const pix = (canvas: OffscreenCanvas) => {
      const ctx = canvas.getContext("2d");
      assert.ok(ctx);
      return [...ctx!.getImageData(0, 0, 8, 8).data];
    };
    assert.deepEqual(pix(a.canvas), pix(again!.canvas));
  });

  it("caps draft rasters and keeps native layout at project size", () => {
    assert.deepEqual(threeRasterSize(1920, 1080, "high"), {
      width: 1920,
      height: 1080,
    });
    assert.deepEqual(threeRasterSize(1920, 1080, "draft"), {
      width: 960,
      height: 540,
    });
    assert.deepEqual(threeRasterSize(64, 36, "draft"), {
      width: 64,
      height: 36,
    });

    const params = starterThreeParams();
    const draft = rasterizeThreeOverlay({
      params,
      width: 1920,
      height: 1080,
      localMs: 400,
      durationMs: 4000,
      quality: "draft",
    });
    if (!draft) return;
    assert.equal(draft.width, 960);
    assert.equal(draft.height, 540);

    const source = threeLayerToSource(
      {
        sourceMs: 0,
        three: { params, localMs: 400, durationMs: 4000 },
      },
      1920,
      1080,
      "draft",
    );
    assert.ok(source);
    assert.equal(source!.frame?.width, 960);
    assert.equal(source!.layoutSize?.width, 1920);
    assert.equal(source!.layoutSize?.height, 1080);
  });
});
