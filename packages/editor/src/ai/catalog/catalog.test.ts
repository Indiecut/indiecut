import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildCapabilityIndex,
  describeCapability,
  formatDomainIndexForPrompt,
  listRegisteredCapabilities,
} from "./index";
import { getAnthropicTools } from "../protocol/tools";

describe("capability catalog", () => {
  it("registers core and depth capabilities with schema", () => {
    const caps = listRegisteredCapabilities();
    assert.ok(caps.length > 10);
    for (const c of caps) {
      assert.ok(c.id);
      assert.ok(c.schema);
      assert.ok(c.domain);
    }
    const ids = new Set(caps.map((c) => c.id));
    assert.ok(ids.has("clip.transform"));
    assert.ok(ids.has("project.spec"));
    assert.ok(ids.has("timeline.move"));
    assert.ok(ids.has("clip.audio"));
    assert.ok(ids.has("skill.image.generate"));
    assert.ok(ids.has("skill.image.generateStickerPack"));
    assert.ok(ids.has("skill.sfx.generate"));
    assert.ok(ids.has("skill.canvas.generate"));
    assert.ok(ids.has("clip.canvas"));
    assert.ok(ids.has("timeline.insertCanvas"));
    assert.ok(ids.has("clip.three"));
    assert.ok(ids.has("timeline.insertThree"));
    assert.ok(ids.has("media.notes"));
    assert.ok(ids.has("skill.media.notes.read"));
    assert.ok(ids.has("skill.media.notes.write"));
    assert.ok(ids.has("skill.media.notes.complete"));
    assert.ok(ids.has("project.notes"));
    assert.ok(ids.has("skill.project.notes.read"));
    assert.ok(ids.has("skill.project.notes.write"));
    assert.ok(ids.has("skill.project.notes.complete"));
    assert.ok(ids.has("captions.auto"));
    assert.ok(ids.has("media.import"));
    assert.ok(ids.has("skill.voice.generate"));
    assert.ok(!ids.has("assets.stickers"));
  });

  it("omits gated skills when keys missing", () => {
    const bare = buildCapabilityIndex({});
    assert.ok(!bare.some((r) => r.skill === "image.generate"));
    assert.ok(!bare.some((r) => r.skill === "image.generateStickerPack"));
    assert.ok(!bare.some((r) => r.skill === "sfx.generate"));
    assert.ok(!bare.some((r) => r.skill === "canvas.generate"));
    assert.ok(bare.some((r) => r.skill === "media.notes.read"));
    assert.ok(bare.some((r) => r.skill === "media.notes.write"));
    assert.ok(bare.some((r) => r.skill === "media.notes.complete"));
    assert.ok(bare.some((r) => r.skill === "project.notes.read"));
    assert.ok(bare.some((r) => r.skill === "project.notes.write"));
    assert.ok(bare.some((r) => r.skill === "project.notes.complete"));
    const gated = buildCapabilityIndex({
      imageGemini: true,
      chatClaude: true,
      sfxElevenlabs: true,
    });
    assert.ok(gated.some((r) => r.skill === "image.generate"));
    assert.ok(gated.some((r) => r.skill === "image.generateStickerPack"));
    assert.ok(gated.some((r) => r.skill === "sfx.generate"));
    assert.ok(gated.some((r) => r.skill === "canvas.generate"));
  });

  it("describes image.generate with asSticker for AI stickers", async () => {
    const desc = await describeCapability("skill.image.generate");
    assert.ok(desc);
    const schema = JSON.stringify(desc.schema);
    assert.match(schema, /asSticker/);
    const constraints = JSON.stringify(desc.constraints ?? []);
    assert.match(constraints, /asSticker/);
  });

  it("describes image.generateStickerPack with modes and caps", async () => {
    const desc = await describeCapability("skill.image.generateStickerPack");
    assert.ok(desc);
    const schema = JSON.stringify(desc.schema);
    assert.match(schema, /items/);
    assert.match(schema, /icons/);
    assert.match(schema, /variants/);
    const constraints = JSON.stringify(desc.constraints ?? []);
    assert.match(constraints, /2–9|2-9/);
    assert.match(constraints, /image\.generate/);
    assert.match(constraints, /media bin/);
    assert.match(constraints, /insertMedia/);
    assert.doesNotMatch(schema, /startMs|durationMs|trackId/);
  });

  it("describes project.notes.read with pending/completed status", async () => {
    const desc = await describeCapability("skill.project.notes.read");
    assert.ok(desc);
    const schema = JSON.stringify(desc.schema);
    assert.match(schema, /pending/);
    assert.match(schema, /completed/);
  });

  it("describes media.notes.read with pending/completed status", async () => {
    const desc = await describeCapability("skill.media.notes.read");
    assert.ok(desc);
    const schema = JSON.stringify(desc.schema);
    assert.match(schema, /pending/);
    assert.match(schema, /completed/);
    const constraints = JSON.stringify(desc.constraints ?? []);
    assert.match(constraints, /pending/);
  });

  it("describes a capability with JSON schema", async () => {
    const desc = await describeCapability("clip.transform");
    assert.ok(desc);
    assert.equal(desc.id, "clip.transform");
    assert.ok(desc.schema);
  });

  it("describes clip.text with runs and recipe", async () => {
    const desc = await describeCapability("clip.text");
    assert.ok(desc);
    assert.equal(desc.id, "clip.text");
    const schema = JSON.stringify(desc.schema);
    assert.match(schema, /runs/);
    assert.match(schema, /gradient/);
    assert.match(schema, /highlight/);
    const recipe = String(desc.recipe ?? "");
    assert.match(recipe, /text\.runs/);
    assert.doesNotMatch(recipe, /template catalog|500 templates/i);
    assert.match(recipe, /editor UI only/i);
  });

  it("does not advertise canvas presets to agents", async () => {
    const insert = await describeCapability("timeline.insertCanvas");
    assert.ok(insert);
    assert.doesNotMatch(String(insert.summary), /presetId|tactical_hud/i);
    assert.match(JSON.stringify(insert.constraints ?? []), /canvas\.generate/);
    const recipe = String(
      (await describeCapability("clip.canvas"))?.recipe ?? "",
    );
    assert.doesNotMatch(recipe, /tactical_hud|presetId/i);
    assert.match(recipe, /canvas\.generate/);
    assert.match(recipe, /canvasBlock/);
  });

  it("keeps bundled sticker catalogs out of the agent index", async () => {
    const ids = listRegisteredCapabilities().map((c) => c.id);
    assert.ok(!ids.includes("assets.stickers"));
    const insert = await describeCapability("timeline.insertSticker");
    assert.ok(insert);
    assert.match(String(insert.summary), /shape/i);
    assert.match(JSON.stringify(insert.constraints ?? []), /editor UI only/i);
    const prompt = formatDomainIndexForPrompt({ imageGemini: true });
    assert.doesNotMatch(prompt, /assets\.stickers/);
    assert.doesNotMatch(prompt, /kind=stickers/);
  });

  it("exposes exactly 9 Anthropic protocol tools", () => {
    const tools = getAnthropicTools();
    assert.equal(tools.length, 9);
    const names = tools.map((t) => t.name).sort();
    assert.deepEqual(names, [
      "audio_analyze",
      "capabilities_list",
      "capability_describe",
      "document_patch",
      "import_media",
      "inspect",
      "skill_run",
      "stage_capture",
      "timeline_edit",
    ]);
  });

  it("formats a domain index for the system prompt", () => {
    const text = formatDomainIndexForPrompt({ imageGemini: true });
    assert.match(text, /clip\.transform/);
    assert.match(text, /Capability domains/);
  });
});
