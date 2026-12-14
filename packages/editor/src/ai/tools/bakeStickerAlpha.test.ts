import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_REMOVE_BG_KEY_COLOR } from "../../project/removeBgDefaults";
import { keyRgbaBuffer } from "./bakeStickerAlpha";

describe("keyRgbaBuffer", () => {
  it("keys default green to transparent and keeps red subject", () => {
    const w = 8;
    const h = 8;
    const rgba = new Uint8ClampedArray(w * h * 4);
    const [kr, kg, kb] = DEFAULT_REMOVE_BG_KEY_COLOR;
    for (let i = 0; i < rgba.length; i += 4) {
      rgba[i] = kr;
      rgba[i + 1] = kg;
      rgba[i + 2] = kb;
      rgba[i + 3] = 255;
    }
    // 2×2 red block in the center
    for (let y = 3; y <= 4; y++) {
      for (let x = 3; x <= 4; x++) {
        const i = (y * w + x) * 4;
        rgba[i] = 220;
        rgba[i + 1] = 40;
        rgba[i + 2] = 40;
        rgba[i + 3] = 255;
      }
    }

    const keyed = keyRgbaBuffer(rgba, w, h, { tightCrop: true });
    assert.ok(keyed.width <= w && keyed.height <= h);

    let transparent = 0;
    let opaqueRed = 0;
    for (let i = 0; i < keyed.rgba.length; i += 4) {
      const a = keyed.rgba[i + 3]!;
      if (a < 8) transparent++;
      else if (keyed.rgba[i]! > 180 && keyed.rgba[i + 1]! < 80) opaqueRed++;
    }
    assert.ok(transparent > 0);
    assert.ok(opaqueRed >= 4);
  });
});
