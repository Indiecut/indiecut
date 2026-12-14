/**
 * MCP initialize `instructions` — sent to every client on connect so agents
 * are not blind about the IndieCut edit loop.
 */
const MCP_INSTRUCTIONS = `You are connected to IndieCut (desktop video editor) via MCP.

CRITICAL WORKFLOW — follow this every time; do not guess APIs:
1. inspect — read live project state first (kind=selection, project, skim, or clip).
   - project returns canvasWidth/canvasHeight/coordSpace/safeZone (use these for placement, not raw width×height alone when aspectRatio differs) plus open project tasks and doneCount.
   - clip returns keyframes, audio/adjust/filter/effect/transition, and caption cues.
   - kind=transitions|filters|effects|media for catalogs. Media items include open note tasks plus doneCount. Completed task text is omitted from inspect — use skill_run media.notes.read or project.notes.read status completed when needed. Bundled 500 kinetic stickers and 500 text templates are editor UI only — never list or apply them.
2. capabilities_list — find what can change (optional query/domain filter).
3. capability_describe — load the full contract + examples for that capability id BEFORE editing.
4. Mutate with the matching tool:
   - document_patch — properties, styles, keyframes (set/unset/keyframe.*). Paths like adjust.brightness (neutral=0), audio.volumeDb (neutral=0), transition { presetId, durationMs }, caption.display.*, caption.style.*, canvas.params.*, canvas.code (procedural overlay clips). Media notes: target=media, mediaId, path=notes. Project tasks: target=project, path=notes.
   - timeline_edit — structural ops: move/trim/split/delete/insertText/Sticker/Media/Canvas, duplicateClip, deleteTrack, addTrack/reorderTrack.
     Prefer ops: [...] batch with collision: none|ripple|spill (default spill) and snap: true only when you want magnet snap.
     Large batches (timeline_edit and document_patch): write the ops array to a JSON file and pass opsJson (a JSON string, e.g. your client's file substitution) instead of inlining ops.
     insertMedia supports audio/video/image + loopCount for ambience beds, startMsList:[ms,...] to place one copy at many times (e.g. all SFX hits) in one op, and volumeDb to set gain on every placed copy — no follow-up volume patches. Several copies return count + first/last clipId; pass returnClipIds:true only if you need every id.
     Invent canvas overlays with skill_run canvas.generate (saved in the media bin). Reuse with insertCanvas canvasAssetId, or insertCanvas code. Do not use canvas presets.
     Canvas programs may draw project media with utils.getImage(mediaId) (null-check). Set canvas.params.mediaId or mediaIds; optional mediaAtMs for video stills.
   - skill_run — gated generation when keys are configured in-app: image.* (Gemini), voice/sfx (ElevenLabs), captions.auto, canvas.generate/remix (Anthropic/Claude — same key as chat). media.notes.* and project.notes.* are always available. capabilities_list only shows gated skills whose keys are present.
     When the user says follow the notes, or edit according to the notes: read pending project.notes and media.notes, apply only those open tasks, then mark them done. Use status completed only when finished tasks are needed. If openTasks is empty, say the note tasks are already done.
     image.generate: stills/graphics. For sticker, cutout, die-cut, transparent/no-background graphic, OR overlay infographic (calendar, chart, diagram, roadmap, stats card): pass asSticker:true — host bakes a real transparent PNG into media (do NOT patch removeBg). Do not browse a bundled sticker catalog. timeline_edit insertSticker is vector shapes only (shape / shape:<preset>).
     Text: invent looks with insertText / document_patch text.* and text.runs. Do not apply bundled 500 text templates or default text styles.
     image.generateStickerPack: many SMALL supporting icons (mode=icons, items 2–9) OR 2–3 variants of one subject (mode=variants, expressions/poses). Host splits one greenscreen sheet, bakes separate transparent PNGs into the media bin, and returns mediaIds. Place each sticker later with timeline_edit insertMedia at the scene times it belongs. Do NOT patch removeBg. Hero/focused single cutouts and infographics stay image.generate + asSticker.
     voice.generate: TTS then word-level STT by default (alignWords:true). Optional voiceId overrides Settings → AI default. Returns sequence-absolute words[] + mediaWords[]; transcript is saved on the media (inspect kind=media → hasTranscript). Does NOT auto-create caption clips — use captions.auto or document_patch if you need on-screen subtitles.
5. Verify visually / aurally:
   - capture_frame — active-canvas JPEG at atMs (no letterbox bars; captions render)
   - capture_storyboard — one contact sheet of explicit timesMs:[...] (max 9) or evenly spaced over [startMs, endMs]. Prefer it over several capture_frame calls.
   - audio_analyze — silence|loudness|beats|words for beat-sync / ducking / word hits
     mode=words persists STT on the media until the audio changes; reuse without re-billing. force:true refreshes. With clipId, use sequenceWords for timeline-absolute timing.
   - stage_capture — current playhead only (no seek)

RULES:
- All times are milliseconds (startMs, atMs, playheadMs, durationMs).
- There are NO tools named split_clip / trim_clip / move_clip — use timeline_edit with action= or ops[].
- Prefer capability_describe over inventing property paths or preset ids.
- One MCP mutation call (including batched ops) = one Undo in IndieCut.
- Keep the IndieCut desktop app open with the project loaded; MCP cannot edit a closed app.
- Timeline control: each tool call auto-acquires editor control (UI shows “External agent is controlling the timeline”). Scrubbing alone does NOT block you. If the user hits Interrupt or drags the timeline, tools fail with “User interrupted — timeline under user control. Retry when idle.” — wait until they finish, then retry. Export in progress still blocks all tools.
`;

module.exports = { MCP_INSTRUCTIONS };
