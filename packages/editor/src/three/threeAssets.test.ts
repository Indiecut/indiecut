import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  cloneThreeModel,
  setThreeImages,
  textureFor,
} from "./threeAssets";
import { starterThreeParams } from "./threeProgram";
import {
  getLastThreeRuntimeError,
  rasterizeThreeOverlay,
} from "./threeLayerSource";
import { OLD_THREE_JSON_ERROR } from "./threeProgram";

describe("three textures and models", () => {
  it("applies nearest filtering on maps", () => {
    const plate = { width: 4, height: 4 } as unknown as CanvasImageSource;
    setThreeImages(new Map([["media_tile", plate]]));
    const texture = textureFor("media_tile", "nearest", [2, 2]);
    assert.ok(texture);
    assert.equal(texture!.magFilter, 1003);
    assert.equal(texture!.repeat.x, 2);
  });

  it("returns null for unknown model mediaIds", () => {
    assert.equal(cloneThreeModel("media_missing"), null);
  });

  it("skips old JSON clips", () => {
    const raster = rasterizeThreeOverlay({
      params: {
        name: "Old",
        code: "",
        params: { background: "studio" },
        runtimeError: OLD_THREE_JSON_ERROR,
      },
      width: 64,
      height: 36,
      localMs: 0,
      durationMs: 1000,
    });
    assert.equal(raster, null);
    assert.equal(getLastThreeRuntimeError(), OLD_THREE_JSON_ERROR);
    const starter = rasterizeThreeOverlay({
      params: starterThreeParams(),
      width: 64,
      height: 36,
      localMs: 0,
      durationMs: 1000,
    });
    if (!starter) return;
    assert.equal(starter.width, 64);
  });
});
