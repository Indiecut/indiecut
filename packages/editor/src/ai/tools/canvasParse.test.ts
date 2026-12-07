import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseDelimitedCanvasResponse } from "./canvasTools";

describe("parseDelimitedCanvasResponse", () => {
  it("parses META + CODE with quotes and newlines in the body", () => {
    const code = `ctx.fillStyle = p.color;\nctx.fillText("LOCK", w/2, h/2);`;
    const raw = `<<<META>>>
{"name":"HUD","category":"HUD","blendMode":"screen","defaultColor":"#22d3ee","defaultText":"LOCK"}
<<<CODE>>>
${code}
<<<END>>>`;
    const parsed = parseDelimitedCanvasResponse(raw);
    assert.equal(parsed.name, "HUD");
    assert.equal(parsed.defaultColor, "#22d3ee");
    assert.equal(parsed.code, code);
  });

  it("falls back to legacy JSON with embedded code", () => {
    const parsed = parseDelimitedCanvasResponse(
      JSON.stringify({
        name: "Ring",
        category: "VFX",
        code: "ctx.beginPath();",
        defaultColor: "#fff",
        defaultText: "X",
      }),
    );
    assert.equal(parsed.name, "Ring");
    assert.equal(parsed.code, "ctx.beginPath();");
  });
});
