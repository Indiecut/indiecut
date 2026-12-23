import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyCanvasBlockPatch,
  canvasBlockManifest,
  ensureBlockedCanvasCode,
  hashCanvasBlock,
  inspectCanvasBlock,
  lintCanvasBlocks,
  parseCanvasBlocks,
  wrapLegacyCanvasCode,
} from "./canvasBlocks";
import { compileCanvasCode, defaultCanvasParams } from "./compileCanvasCode";
import { createCanvasUtils } from "./canvasUtils";

const BLOCKED = `/* @block id="layout" */
utils.block("layout", [], () => ({ pad: 8, barY: 12 }));
/* @endblock */

/* @block id="hud" */
utils.block("hud", ["layout"], (layout) => ({
  draw() {
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, layout.pad, layout.barY);
  },
}));
/* @endblock */

utils.run(["layout", "hud"]);
`;

describe("canvasBlocks", () => {
  it("treats a flat body as legacy main", () => {
    const parsed = parseCanvasBlocks("ctx.fillRect(0,0,1,1);");
    assert.equal(parsed.legacy, true);
    assert.equal(parsed.blocks[0]?.id, "main");
    assert.equal(lintCanvasBlocks("ctx.fillRect(0,0,1,1);"), null);
  });

  it("parses blocked programs and hashes", () => {
    const parsed = parseCanvasBlocks(BLOCKED);
    assert.equal(parsed.legacy, false);
    assert.deepEqual(
      parsed.blocks.map((b) => b.id),
      ["layout", "hud"],
    );
    assert.deepEqual(parsed.blocks[1]?.deps, ["layout"]);
    assert.deepEqual(parsed.blockOrder, ["layout", "hud"]);
    assert.equal(parsed.blocks[0]?.hash, hashCanvasBlock(parsed.blocks[0]!.source));
    assert.equal(lintCanvasBlocks(BLOCKED), null);
  });

  it("rejects missing deps and oversize multi-blocks", () => {
    const missing = BLOCKED.replace('["layout"]', '["nope"]');
    assert.match(String(lintCanvasBlocks(missing)), /missing block nope/);
    const long = Array.from({ length: 130 }, (_, i) => `const n${i} = ${i};`).join(
      "\n",
    );
    const oversize = `/* @block id="fx" */
utils.block("fx", [], () => ({
  draw() {
    ${long}
  },
}));
/* @endblock */

/* @block id="b" */
utils.block("b", [], () => ({ draw() {} }));
/* @endblock */

utils.run(["fx","b"]);
`;
    assert.match(String(lintCanvasBlocks(oversize)), /exceeds 120/);
  });

  it("allows shared math blocks up to 240 lines", () => {
    const mathLines = Array.from(
      { length: 200 },
      (_, i) => `  const n${i} = ${i};`,
    ).join("\n");
    const program = `/* @block id="math" */
utils.block("math", [], () => {
${mathLines}
  return { n: 1 };
});
/* @endblock */

/* @block id="hud" */
utils.block("hud", ["math"], (math) => ({
  draw() { ctx.fillRect(0, 0, math.n, math.n); },
}));
/* @endblock */

utils.run(["math", "hud"]);
`;
    assert.equal(lintCanvasBlocks(program), null);
    const tooBig = program.replace(
      "  return { n: 1 };",
      `${Array.from({ length: 50 }, (_, i) => `  const extra${i} = ${i};`).join("\n")}\n  return { n: 1 };`,
    );
    assert.match(String(lintCanvasBlocks(tooBig)), /exceeds 240/);
  });

  it("patches one block and keeps the other", () => {
    const hud = parseCanvasBlocks(BLOCKED).blocks.find((b) => b.id === "hud")!;
    const next = applyCanvasBlockPatch(BLOCKED, {
      blockId: "hud",
      expectedHash: hud.hash,
      code: `utils.block("hud", ["layout"], (layout) => ({
  draw() {
    ctx.fillStyle = p.color;
    ctx.fillText("NEW", layout.pad, layout.barY);
  },
}));`,
    });
    assert.equal(next.ok, true);
    if (!next.ok) return;
    assert.match(next.code, /fillText\("NEW"/);
    assert.match(next.code, /pad: 8/);
    const stale = applyCanvasBlockPatch(BLOCKED, {
      blockId: "hud",
      expectedHash: "nope",
      code: hud.source,
    });
    assert.equal(stale.ok, false);
  });

  it("wraps legacy code and inspects one block", () => {
    const wrapped = wrapLegacyCanvasCode("ctx.fillRect(0,0,10,10);");
    assert.equal(lintCanvasBlocks(wrapped), null);
    const view = inspectCanvasBlock(wrapped, "main");
    assert.equal(view.ok, true);
    const manifest = canvasBlockManifest(wrapped);
    assert.equal(manifest.legacy, false);
    assert.equal(manifest.blocks[0]?.id, "main");
    assert.equal(ensureBlockedCanvasCode(BLOCKED).includes("utils.run"), true);
  });

  it("runs isolated blocks in order", () => {
    const compiled = compileCanvasCode(BLOCKED);
    assert.equal(compiled instanceof Error, false);
    if (compiled instanceof Error) return;
    const drawn: string[] = [];
    const ctx = {
      fillStyle: "",
      fillText(text: string) {
        drawn.push(text);
      },
    } as unknown as CanvasRenderingContext2D;
    const utils = createCanvasUtils({ localT: 0, progress: 0, fade: 1 });
    compiled(
      ctx,
      100,
      50,
      0,
      3,
      defaultCanvasParams({ text: "LOCK", color: "#fff" }),
      utils,
    );
    assert.deepEqual(drawn, ["LOCK"]);
  });
});
