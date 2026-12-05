import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  compileCanvasCode,
  defaultCanvasParams,
  lintCanvasCode,
} from "./compileCanvasCode";
import {
  CANVAS_PRESETS,
  canvasPresetToClipParams,
} from "./canvasPresets";
import { placeCanvasOnTracks } from "../media/addCanvasToTimeline";

describe("compileCanvasCode", () => {
  it("rejects Math.random and fetch", () => {
    assert.match(String(lintCanvasCode("Math.random()")), /Math\.random/);
    assert.match(String(lintCanvasCode("fetch('https://x')")), /fetch|URL/i);
  });

  it("compiles a trivial body", () => {
    const fn = compileCanvasCode("ctx.fillStyle = p.color; ctx.fillRect(0,0,10,10);");
    assert.equal(fn instanceof Error, false);
  });

  it("every seeded preset compiles", () => {
    for (const preset of CANVAS_PRESETS) {
      const fn = compileCanvasCode(preset.code);
      assert.equal(
        fn instanceof Error,
        false,
        `${preset.id}: ${fn instanceof Error ? fn.message : ""}`,
      );
    }
  });
});

describe("placeCanvasOnTracks", () => {
  it("creates a canvas clip on a canvas track", () => {
    const preset = CANVAS_PRESETS[0]!;
    const placed = placeCanvasOnTracks({
      tracks: [],
      canvas: canvasPresetToClipParams(preset),
      durationMs: preset.defaultDurationMs,
      blendMode: preset.blendMode,
      playheadMs: 1200,
      magnetEnabled: false,
      pxPerSec: 100,
    });
    assert.ok(placed);
    assert.equal(placed!.clip.kind, "canvas");
    assert.equal(placed!.clip.startMs, 1200);
    assert.ok(placed!.clip.canvas?.code);
    assert.equal(placed!.clip.canvas?.params.color, defaultCanvasParams(preset.params).color);
    const track = placed!.tracks.find((t) => t.id === placed!.trackId);
    assert.ok(track);
    assert.equal(track!.type, "canvas");
  });
});
