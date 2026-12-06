import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  collectCanvasImageMediaIds,
  resolveCanvasImageSourceMs,
} from "./canvasImageMedia";
import { createCanvasUtils } from "./canvasUtils";
import { rasterizeCanvasOverlay } from "./rasterizeCanvasOverlay";
import { defaultCanvasParams } from "./compileCanvasCode";

describe("collectCanvasImageMediaIds", () => {
  it("reads params.mediaId and mediaIds", () => {
    assert.deepEqual(
      collectCanvasImageMediaIds("", {
        text: "x",
        color: "#fff",
        speed: 1,
        intensity: 1,
        scale: 1,
        mediaId: "media_a",
        mediaIds: "media_b, media_c",
      }),
      ["media_a", "media_b", "media_c"],
    );
  });

  it("scans getImage string literals in code", () => {
    const code = `
      const a = utils.getImage("media_lit");
      const b = utils.getImage('media_other');
      const c = utils.getImage(p.mediaId);
    `;
    assert.deepEqual(collectCanvasImageMediaIds(code, null), [
      "media_lit",
      "media_other",
    ]);
  });
});

describe("resolveCanvasImageSourceMs", () => {
  it("prefers mediaAtMs then falls back to local ms", () => {
    assert.equal(resolveCanvasImageSourceMs({ mediaAtMs: 1500 }, 40), 1500);
    assert.equal(resolveCanvasImageSourceMs({ mediaAtMs: "900" }, 40), 900);
    assert.equal(resolveCanvasImageSourceMs({}, 250), 250);
  });
});

describe("utils.getImage", () => {
  it("returns null when missing and the plate when present", () => {
    const plate = { width: 8, height: 8 } as unknown as CanvasImageSource;
    const utils = createCanvasUtils({
      localT: 0.5,
      progress: 0.5,
      fade: 1,
      images: new Map([["media_ok", plate]]),
    });
    assert.equal(utils.getImage("missing"), null);
    assert.equal(utils.getImage("media_ok"), plate);
  });

  it("rasterizes a body that drawImages a plate when OffscreenCanvas exists", () => {
    if (typeof OffscreenCanvas === "undefined") return;
    const plate = new OffscreenCanvas(4, 4);
    const pctx = plate.getContext("2d");
    assert.ok(pctx);
    pctx.fillStyle = "#f00";
    pctx.fillRect(0, 0, 4, 4);

    const raster = rasterizeCanvasOverlay({
      code: `
        const img = utils.getImage(p.mediaId);
        if (img) ctx.drawImage(img, 0, 0, w, h);
      `,
      params: defaultCanvasParams({ mediaId: "media_plate" }),
      width: 16,
      height: 9,
      tSec: 0.2,
      durSec: 2,
      localTSec: 0.2,
      images: new Map([["media_plate", plate]]),
    });
    assert.ok(raster);
    assert.equal(raster!.width, 16);
    assert.equal(raster!.height, 9);
  });
});
