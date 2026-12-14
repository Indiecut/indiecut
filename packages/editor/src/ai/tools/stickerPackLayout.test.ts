import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_REMOVE_BG_KEY_COLOR } from "../../project/removeBgDefaults";
import { STICKER_GREEN_HEX } from "./stickerGreenScreen";
import {
  inferStickerPackMode,
  normalizeStickerPackItems,
  resolveStickerPackLayout,
  validateStickerPackItems,
  withStickerPackGreenScreen,
} from "./stickerPackLayout";

describe("resolveStickerPackLayout", () => {
  it("maps variants 2 and 3 to landscape rows", () => {
    assert.deepEqual(resolveStickerPackLayout("variants", 2), {
      cols: 2,
      rows: 1,
      aspectRatio: "3:2",
      cellCount: 2,
    });
    assert.deepEqual(resolveStickerPackLayout("variants", 3), {
      cols: 3,
      rows: 1,
      aspectRatio: "16:9",
      cellCount: 3,
    });
  });

  it("maps icons counts to fixed grids", () => {
    assert.deepEqual(resolveStickerPackLayout("icons", 2), {
      cols: 2,
      rows: 1,
      aspectRatio: "3:2",
      cellCount: 2,
    });
    assert.deepEqual(resolveStickerPackLayout("icons", 3), {
      cols: 3,
      rows: 1,
      aspectRatio: "16:9",
      cellCount: 3,
    });
    assert.deepEqual(resolveStickerPackLayout("icons", 4), {
      cols: 2,
      rows: 2,
      aspectRatio: "1:1",
      cellCount: 4,
    });
    assert.deepEqual(resolveStickerPackLayout("icons", 5), {
      cols: 3,
      rows: 2,
      aspectRatio: "3:2",
      cellCount: 6,
    });
    assert.deepEqual(resolveStickerPackLayout("icons", 6), {
      cols: 3,
      rows: 2,
      aspectRatio: "3:2",
      cellCount: 6,
    });
    assert.deepEqual(resolveStickerPackLayout("icons", 9), {
      cols: 3,
      rows: 3,
      aspectRatio: "1:1",
      cellCount: 9,
    });
  });

  it("rejects out-of-range counts", () => {
    assert.throws(() => resolveStickerPackLayout("variants", 4));
    assert.throws(() => resolveStickerPackLayout("icons", 1));
    assert.throws(() => resolveStickerPackLayout("icons", 10));
  });
});

describe("normalize / validate / infer", () => {
  it("normalizes items and validates caps", () => {
    assert.deepEqual(normalizeStickerPackItems([" a ", "", "b", 3]), [
      "a",
      "b",
    ]);
    assert.equal(validateStickerPackItems("icons", ["a"]).ok, false);
    assert.equal(validateStickerPackItems("icons", ["a", "b"]).ok, true);
    assert.equal(
      validateStickerPackItems("variants", ["a", "b", "c", "d"]).ok,
      false,
    );
  });

  it("infers icons when mode omitted", () => {
    assert.equal(inferStickerPackMode(4), "icons");
    assert.equal(inferStickerPackMode(2, "variants"), "variants");
  });
});

describe("withStickerPackGreenScreen", () => {
  it("includes green plate, grid size, and numbered cells", () => {
    const out = withStickerPackGreenScreen({
      mode: "icons",
      items: ["tiny house", "key", "red X"],
      style: "flat Vox icon",
    });
    assert.match(out, /3×1 grid/i);
    assert.match(out, new RegExp(STICKER_GREEN_HEX, "i"));
    assert.match(
      out,
      new RegExp(`RGB ${DEFAULT_REMOVE_BG_KEY_COLOR.join(",")}`),
    );
    assert.match(out, /Cell 1: tiny house/);
    assert.match(out, /Cell 2: key/);
    assert.match(out, /Cell 3: red X/);
    assert.match(out, /flat Vox icon/);
    assert.match(out, /gutters/i);
    assert.doesNotMatch(out, /transparent/i);
  });

  it("stresses same identity for variants and notes empty cells", () => {
    const out = withStickerPackGreenScreen({
      mode: "icons",
      items: ["a", "b", "c", "d", "e"],
    });
    assert.match(out, /3×2 grid/i);
    assert.match(out, /Cells 6–6: leave empty/i);

    const variants = withStickerPackGreenScreen({
      mode: "variants",
      items: ["smile", "frown", "wave"],
    });
    assert.match(variants, /SAME person\/object identity/i);
    assert.match(variants, /Cell 1: smile/);
  });
});
