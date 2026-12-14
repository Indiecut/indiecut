import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveStickerPackLayout } from "./stickerPackLayout";
import {
  cellRect,
  findNonKeyBBox,
  paintSyntheticPackSheet,
  splitStickerPackRgba,
} from "./splitStickerPackSheet";

describe("splitStickerPackSheet", () => {
  it("finds non-key bbox inside a cell", () => {
    const layout = resolveStickerPackLayout("icons", 2);
    const sheet = paintSyntheticPackSheet({
      layout,
      width: 200,
      height: 100,
      occupiedCells: [0],
    });
    const rect = cellRect(layout, 0, sheet.width, sheet.height);
    const bbox = findNonKeyBBox(sheet.data, sheet.width, sheet.height, rect);
    assert.ok(bbox);
    assert.ok(bbox!.count >= 24);
    assert.ok(bbox!.x0 >= rect.x0 && bbox!.x1 <= rect.x1);
  });

  it("splits a 2-cell synthetic sheet into two crops", () => {
    const layout = resolveStickerPackLayout("icons", 2);
    const sheet = paintSyntheticPackSheet({
      layout,
      width: 240,
      height: 120,
      occupiedCells: [0, 1],
    });
    const result = splitStickerPackRgba({
      data: sheet.data,
      width: sheet.width,
      height: sheet.height,
      layout,
      labels: ["left", "right"],
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.stickers.length, 2);
    assert.equal(result.failedLabels.length, 0);
    assert.equal(result.stickers[0]!.label, "left");
    assert.equal(result.stickers[1]!.label, "right");
    for (const crop of result.stickers) {
      assert.ok(crop.width >= 8 && crop.height >= 8);
      // Crops bake green → transparent; subject stays opaque.
      let transparent = 0;
      let red = 0;
      for (let i = 0; i < crop.rgba.length; i += 4) {
        const r = crop.rgba[i]!;
        const g = crop.rgba[i + 1]!;
        const a = crop.rgba[i + 3]!;
        if (a < 8) transparent++;
        else if (r > 180 && g < 80) red++;
      }
      assert.ok(transparent > 0, "expected transparent pixels in crop");
      assert.ok(red > 0, "expected subject pixels in crop");
    }
  });

  it("fails when too many cells are empty", () => {
    const layout = resolveStickerPackLayout("icons", 4);
    const sheet = paintSyntheticPackSheet({
      layout,
      width: 200,
      height: 200,
      occupiedCells: [0],
    });
    const result = splitStickerPackRgba({
      data: sheet.data,
      width: sheet.width,
      height: sheet.height,
      layout,
      labels: ["a", "b", "c", "d"],
    });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.ok(result.failedLabels.length >= 3);
  });
});
