import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  clampStoryboardFrameCount,
  formatStoryboardLabel,
  sampleStoryboardTimes,
  storyboardGridLayout,
} from "./storyboardGrid";

describe("storyboardGrid", () => {
  it("samples inclusive endpoints for n>=2", () => {
    assert.deepEqual(sampleStoryboardTimes(0, 1000, 2), [0, 1000]);
    assert.deepEqual(sampleStoryboardTimes(0, 3000, 4), [0, 1000, 2000, 3000]);
  });

  it("clamps frame count 1–9 (default 4)", () => {
    assert.equal(clampStoryboardFrameCount(undefined), 4);
    assert.equal(clampStoryboardFrameCount(0), 1);
    assert.equal(clampStoryboardFrameCount(99), 9);
    assert.equal(clampStoryboardFrameCount(3.6), 4);
  });

  it("formats labels", () => {
    assert.equal(formatStoryboardLabel(250), "250ms");
    assert.equal(formatStoryboardLabel(1500), "1.50s");
  });

  it("picks grid layout", () => {
    assert.deepEqual(storyboardGridLayout(1), { cols: 1, rows: 1 });
    assert.deepEqual(storyboardGridLayout(4), { cols: 2, rows: 2 });
    assert.deepEqual(storyboardGridLayout(9), { cols: 3, rows: 3 });
    assert.deepEqual(storyboardGridLayout(5), { cols: 3, rows: 2 });
  });
});
