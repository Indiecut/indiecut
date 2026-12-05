import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseCaptionProps } from "../../project/persistence";
import { normalizeTextProps } from "../../text/runs";
import { captionTextForCue } from "./resolveCaptionText";

describe("caption persistence round-trip", () => {
  it("keeps cue text after reload even when saved style had empty runs", () => {
    const parsed = parseCaptionProps({
      position: "bottom",
      style: {
        fontSize: 48,
        color: "#ffffff",
        align: "center",
        // Stale empty runs written by an older save/normalize path.
        runs: [{ text: "" }],
      },
      cues: [
        {
          id: "cue_1",
          startMs: 0,
          endMs: 2000,
          text: "Hello world",
          style: {
            fontWeight: 700,
            runs: [{ text: "" }],
          },
        },
      ],
    });
    assert.ok(parsed);
    assert.equal("runs" in (parsed!.style as object), false);
    assert.equal("runs" in (parsed!.cues[0]!.style as object), false);

    const text = captionTextForCue(parsed!, parsed!.cues[0]!);
    assert.ok(text);
    const normalized = normalizeTextProps(text!);
    assert.equal(normalized.content, "Hello world");
    assert.ok(normalized.runs?.[0]?.text === "Hello world");
  });
});
