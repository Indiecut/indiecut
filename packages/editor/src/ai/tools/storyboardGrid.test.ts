import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  clampStoryboardFrameCount,
  formatStoryboardLabel,
  resolveStoryboardTimes,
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

  it("resolves explicit timesMs in the given order", () => {
    const r = resolveStoryboardTimes({ timesMs: [4000, 1200.4, 9000] });
    assert.ok(r.ok);
    assert.deepEqual(r.times, [4000, 1200, 9000]);
    assert.equal(r.startMs, 1200);
    assert.equal(r.endMs, 9000);
  });

  it("rejects invalid timesMs and missing ranges", () => {
    const tooMany = resolveStoryboardTimes({ timesMs: Array(10).fill(0) });
    assert.equal(tooMany.ok, false);
    const empty = resolveStoryboardTimes({ timesMs: [] });
    assert.equal(empty.ok, false);
    const nonNumber = resolveStoryboardTimes({ timesMs: [1, "2"] });
    assert.equal(nonNumber.ok, false);
    const missing = resolveStoryboardTimes({});
    assert.ok(!missing.ok && missing.data.error === "missing_range");
  });

  it("falls back to evenly sampled range", () => {
    const r = resolveStoryboardTimes({ startMs: 0, endMs: 3000, frames: 4 });
    assert.ok(r.ok);
    assert.deepEqual(r.times, [0, 1000, 2000, 3000]);
  });

  it("picks grid layout", () => {
    assert.deepEqual(storyboardGridLayout(1), { cols: 1, rows: 1 });
    assert.deepEqual(storyboardGridLayout(4), { cols: 2, rows: 2 });
    assert.deepEqual(storyboardGridLayout(9), { cols: 3, rows: 3 });
    assert.deepEqual(storyboardGridLayout(5), { cols: 3, rows: 2 });
  });
});
