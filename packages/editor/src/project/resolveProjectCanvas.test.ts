import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  longEdgeForResolutionMode,
  normalizeProjectSize,
  parseAspectRatio,
  resolveProjectCanvas,
  sizeForAspectAndMode,
} from "./resolveProjectCanvas";

describe("parseAspectRatio", () => {
  it("parses ratios and decimals", () => {
    assert.deepEqual(parseAspectRatio("16:9"), { w: 16, h: 9 });
    assert.deepEqual(parseAspectRatio("9:16"), { w: 9, h: 16 });
    assert.deepEqual(parseAspectRatio("1:1"), { w: 1, h: 1 });
    assert.deepEqual(parseAspectRatio("1.5"), { w: 1.5, h: 1 });
    assert.equal(parseAspectRatio("custom"), null);
    assert.equal(parseAspectRatio("0:9"), null);
  });
});

describe("sizeForAspectAndMode", () => {
  it("maps presets at 1080p", () => {
    assert.deepEqual(sizeForAspectAndMode("16:9", "1080p"), {
      width: 1920,
      height: 1080,
    });
    assert.deepEqual(sizeForAspectAndMode("9:16", "1080p"), {
      width: 1080,
      height: 1920,
    });
    assert.deepEqual(sizeForAspectAndMode("1:1", "1080p"), {
      width: 1080,
      height: 1080,
    });
  });

  it("uses fallback long edge for adapted", () => {
    assert.equal(longEdgeForResolutionMode("adapted"), 1920);
    assert.equal(longEdgeForResolutionMode("adapted", 1000), 1000);
    assert.equal(longEdgeForResolutionMode("2k"), 2560);
  });
});

describe("resolveProjectCanvas", () => {
  it("fits 9:16 inside a 1920x1080 layout", () => {
    const r = resolveProjectCanvas({
      width: 1920,
      height: 1080,
      aspectRatio: "9:16",
      resolutionMode: "1080p",
    });
    assert.equal(r.aspectMatched, false);
    assert.equal(r.canvasHeight, 1080);
    assert.ok(Math.abs(r.canvasWidth - 608) <= 1);
    assert.equal(r.offsetY, 0);
    assert.equal(r.offsetX, (1920 - r.canvasWidth) / 2);
    assert.equal(r.coordSpace.xMax, r.canvasWidth / 2);
    assert.equal(r.coordSpace.yMin, -540);
  });

  it("reports matched canvas with zero offset", () => {
    const r = resolveProjectCanvas({
      width: 1080,
      height: 1920,
      aspectRatio: "9:16",
    });
    assert.equal(r.aspectMatched, true);
    assert.equal(r.canvasWidth, 1080);
    assert.equal(r.canvasHeight, 1920);
    assert.equal(r.offsetX, 0);
    assert.equal(r.offsetY, 0);
  });
});

describe("normalizeProjectSize", () => {
  const current = {
    width: 1920,
    height: 1080,
    aspectRatio: "16:9",
    resolutionMode: "1080p" as const,
  };

  it("rewrites size when aspect changes to 9:16 at 1080p", () => {
    assert.deepEqual(
      normalizeProjectSize({ aspectRatio: "9:16", resolutionMode: "1080p" }, current),
      { width: 1080, height: 1920, aspectRatio: "9:16" },
    );
  });

  it("derives aspect from w/h when only size changes", () => {
    assert.deepEqual(normalizeProjectSize({ width: 1080, height: 1920 }, current), {
      width: 1080,
      height: 1920,
      aspectRatio: "9:16",
    });
    assert.deepEqual(normalizeProjectSize({ width: 1000, height: 400 }, current), {
      width: 1000,
      height: 400,
      aspectRatio: "5:2",
    });
  });
});
