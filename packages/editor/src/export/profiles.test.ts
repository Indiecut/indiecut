import assert from "node:assert/strict";
import { resolveExportProfile } from "./profiles";

const base = {
  resolution: "1080P" as const,
  bitRate: "recommended" as const,
  frameRate: 30 as const,
};

{
  const p = resolveExportProfile(base);
  assert.equal(p.width, 1920);
  assert.equal(p.height, 1080);
}

{
  const p = resolveExportProfile(base, { aspectRatio: "9:16" });
  assert.equal(p.width, 1080);
  assert.equal(p.height, 1920);
}

{
  const p = resolveExportProfile(base, { aspectRatio: "1:1" });
  assert.equal(p.width, 1080);
  assert.equal(p.height, 1080);
}

{
  const p = resolveExportProfile(
    { ...base, resolution: "720P" },
    { aspectRatio: "9:16" },
  );
  assert.equal(p.width, 720);
  assert.equal(p.height, 1280);
}

console.log("profiles.test.ts: ok");
