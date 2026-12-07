import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  filterWordsInRange,
  wordsToSequenceAbsolute,
  type MediaTranscriptWord,
} from "./mediaTranscript";

const WORDS: MediaTranscriptWord[] = [
  { text: "Welcome", startMs: 40, endMs: 180 },
  { text: "back", startMs: 190, endMs: 310 },
  { text: "creators", startMs: 340, endMs: 600 },
];

describe("mediaTranscript helpers", () => {
  it("filters words overlapping a media-local range", () => {
    assert.deepEqual(filterWordsInRange(WORDS, 0, 200), [
      WORDS[0],
      WORDS[1],
    ]);
    assert.deepEqual(filterWordsInRange(WORDS, 320, 500), [WORDS[2]]);
    assert.deepEqual(filterWordsInRange(WORDS, 700, 900), []);
  });

  it("maps media-local words onto sequence time", () => {
    assert.deepEqual(
      wordsToSequenceAbsolute(WORDS, { startMs: 12_000, inMs: 0 }),
      [
        { text: "Welcome", startMs: 12_040, endMs: 12_180 },
        { text: "back", startMs: 12_190, endMs: 12_310 },
        { text: "creators", startMs: 12_340, endMs: 12_600 },
      ],
    );
    assert.deepEqual(
      wordsToSequenceAbsolute([WORDS[0]!], { startMs: 5_000, inMs: 40 }),
      [{ text: "Welcome", startMs: 5_000, endMs: 5_140 }],
    );
  });
});
