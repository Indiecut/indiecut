import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  compileCanvasCode,
  defaultCanvasParams,
  lintCanvasCode,
} from "./compileCanvasCode";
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
});

describe("placeCanvasOnTracks", () => {
  it("creates a canvas clip on a canvas track", () => {
    const canvas = {
      name: "HUD",
      category: "HUD",
      code: "ctx.fillStyle = p.color; ctx.fillRect(0,0,10,10);",
      params: defaultCanvasParams({ color: "#22d3ee" }),
      runtimeError: null,
    };
    const placed = placeCanvasOnTracks({
      tracks: [],
      canvas,
      durationMs: 4000,
      blendMode: "screen",
      playheadMs: 1200,
      magnetEnabled: false,
      pxPerSec: 100,
    });
    assert.ok(placed);
    assert.equal(placed!.clip.kind, "canvas");
    assert.equal(placed!.clip.startMs, 1200);
    assert.ok(placed!.clip.canvas?.code);
    assert.equal(placed!.clip.canvas?.params.color, "#22d3ee");
    const track = placed!.tracks.find((t) => t.id === placed!.trackId);
    assert.ok(track);
    assert.equal(track!.type, "canvas");
  });
});
