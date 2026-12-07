import assert from "node:assert/strict";
import {
  contentSizeForClip,
  pointInRotatedRect,
  stageGeometryForClip,
} from "./previewHitTest";
import type { Clip, MediaAssetRef } from "../project/types";

// Center of an unrotated box
assert.equal(pointInRotatedRect(100, 50, 100, 50, 40, 20, 0), true);

// Just inside / outside edges
assert.equal(pointInRotatedRect(119, 50, 100, 50, 40, 20, 0), true);
assert.equal(pointInRotatedRect(121, 50, 100, 50, 40, 20, 0), false);
assert.equal(pointInRotatedRect(100, 59, 100, 50, 40, 20, 0), true);
assert.equal(pointInRotatedRect(100, 61, 100, 50, 40, 20, 0), false);

// Outside corner of unrotated box
assert.equal(pointInRotatedRect(130, 70, 100, 50, 40, 20, 0), false);

// 90° rotation: former right edge becomes up/down in local space.
// Point at (100+10, 50) is inside unrotated; after 90° the box swaps axes
// (40×20 → local half 20×10 along screen axes when rotated 90°).
assert.equal(pointInRotatedRect(100, 50, 100, 50, 40, 20, 90), true);
// Along screen +X by 15: outside the rotated 20-tall half-extent? 
// After inverse -90°, (15,0) → (0,15); halfH=10 → outside.
assert.equal(pointInRotatedRect(115, 50, 100, 50, 40, 20, 90), false);
// Along screen +Y by 15: inverse maps toward local +X; halfW=20 → inside.
assert.equal(pointInRotatedRect(100, 65, 100, 50, 40, 20, 90), true);

// Degenerate size never hits
assert.equal(pointInRotatedRect(0, 0, 0, 0, 0, 10, 0), false);

// Landscape still → intrinsic content size; stage geometry hugs letterboxed media.
{
  const clip = {
    id: "c1",
    kind: "image",
    mediaId: "m1",
    startMs: 0,
    durationMs: 3000,
    inMs: 0,
    outMs: 3000,
  } as Clip;
  const mediaIndex = [
    { id: "m1", kind: "image", name: "still", path: "x.png", durationMs: 3000, width: 1920, height: 1080 },
  ] as MediaAssetRef[];
  const size = contentSizeForClip({
    clip,
    playheadMs: 0,
    mediaIndex,
    layoutW: 1080,
    layoutH: 1920,
    previewFitMode: "fit",
  });
  assert.ok(size);
  assert.equal(size!.width, 1920);
  assert.equal(size!.height, 1080);

  const geo = stageGeometryForClip({
    clip,
    contentSize: size!,
    stageW: 270,
    stageH: 480,
    layoutW: 1920, // mismatched layout on purpose
    layoutH: 1080,
    localMs: 0,
    previewFitMode: "fit",
  });
  assert.ok(geo);
  assert.ok(Math.abs(geo!.boxW - 270) < 1);
  assert.ok(Math.abs(geo!.boxH - 151.875) < 1);
  assert.ok(geo!.boxH < geo!.boxW);
}

// Missing media size must not fall back to the project frame.
{
  const clip = {
    id: "c2",
    kind: "image",
    mediaId: "m2",
    startMs: 0,
    durationMs: 3000,
    inMs: 0,
    outMs: 3000,
  } as Clip;
  const size = contentSizeForClip({
    clip,
    playheadMs: 0,
    mediaIndex: [
      { id: "m2", kind: "image", name: "mystery", path: "y.png", durationMs: 3000 },
    ] as MediaAssetRef[],
    layoutW: 1080,
    layoutH: 1920,
    previewFitMode: "fit",
  });
  assert.equal(size, null);
}

console.log("previewHitTest: ok");
