import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createCanvasUtils } from "./canvasUtils";

describe("canvas utils font and strokeDraw", () => {
  it("builds a bundled Inter font string", () => {
    const utils = createCanvasUtils({ localT: 0, progress: 0, fade: 1 });
    const font = utils.font("Inter", 700, 48);
    assert.match(font, /700 48px Inter/);
  });

  it("strokes half of a polyline", () => {
    const points: Array<[number, number]> = [];
    const ctx = {
      beginPath() {},
      moveTo(x: number, y: number) {
        points.push([x, y]);
      },
      lineTo(x: number, y: number) {
        points.push([x, y]);
      },
      stroke() {},
    };
    const utils = createCanvasUtils({ localT: 0, progress: 0, fade: 1 });
    utils.strokeDraw(
      ctx as unknown as CanvasRenderingContext2D,
      [
        [0, 4],
        [32, 4],
      ],
      0.5,
    );
    assert.deepEqual(points[0], [0, 4]);
    assert.deepEqual(points[points.length - 1], [16, 4]);
  });
});
