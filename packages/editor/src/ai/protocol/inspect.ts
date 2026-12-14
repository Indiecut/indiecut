import { buildTimelineSkim } from "../context/assembleContextPack";
import { summarizeTextProps } from "../context/textSummary";
import { timelineDurationMs } from "../../engine/time";
import { loadEffectManifest } from "../../effects/manifest";
import { loadFilterManifest } from "../../filters/manifest";
import type {
  AnimatableProperty,
  CaptionCue,
  Clip,
} from "../../project/types";
import { resolveProjectCanvas } from "../../project/resolveProjectCanvas";
import {
  formatMediaNoteTasks,
  mediaNotesPayload,
  notesForClip,
} from "../../media/mediaNotes";
import { findClip, getEditorStore } from "../../store/editorStore";
import { loadTransitionManifest } from "../../transitions/manifest";
import type { ToolResult } from "../tools/types";

type KeyframeLeaf = {
  path: string;
  staticValue: number;
  keyframes: Array<{
    timeOffsetMs: number;
    value: number;
    easingPresetId?: string;
  }>;
};

function animLeaf(
  path: string,
  prop?: AnimatableProperty<number>,
): KeyframeLeaf | null {
  if (!prop) return null;
  const keyframes = (prop.keyframes ?? []).map((k) => ({
    timeOffsetMs: k.timeOffsetMs,
    value: k.value,
    ...(k.easingPresetId ? { easingPresetId: k.easingPresetId } : {}),
  }));
  return {
    path,
    staticValue: prop.staticValue,
    keyframes,
  };
}

function keyedDetails(clip: Clip): KeyframeLeaf[] {
  const out: KeyframeLeaf[] = [];
  const push = (path: string, prop?: AnimatableProperty<number>) => {
    const leaf = animLeaf(path, prop);
    if (leaf && leaf.keyframes.length > 0) out.push(leaf);
  };
  if (clip.transform) {
    push("transform.x", clip.transform.x);
    push("transform.y", clip.transform.y);
    push("transform.scaleX", clip.transform.scaleX);
    push("transform.scaleY", clip.transform.scaleY);
    push("transform.rotation", clip.transform.rotation);
  }
  push("opacity", clip.opacity);
  push("audio.volumeDb", clip.audio?.volumeDb);
  push("adjust.brightness", clip.adjust?.brightness);
  push("adjust.contrast", clip.adjust?.contrast);
  push("adjust.saturation", clip.adjust?.saturation);
  push("adjust.hue", clip.adjust?.hue);
  push("filter.strength", clip.filter?.strength);
  push("effect.intensity", clip.effect?.intensity);
  return out;
}

function summarizeCue(cue: CaptionCue): Record<string, unknown> {
  return {
    id: cue.id,
    startMs: cue.startMs,
    endMs: cue.endMs,
    text: cue.text,
    hidden: cue.hidden,
    position: cue.position,
    offsetX: cue.offsetX,
    offsetY: cue.offsetY,
    wrapWidth: cue.wrapWidth,
    style: cue.style ? summarizeTextProps({ content: "", ...cue.style }) : undefined,
  };
}

const DEFAULT_CUE_LIMIT = 40;

function pendingNotesText(notes: string | undefined): string | undefined {
  const payload = mediaNotesPayload(notes);
  if (!payload) return undefined;
  return formatMediaNoteTasks(payload.tasks.filter((task) => !task.done));
}

function pendingNoteFields(
  notes: string | undefined,
  scope: "clip" | "selection" | "media",
): Record<string, unknown> {
  const payload = mediaNotesPayload(notes);
  if (!payload) return {};
  if (scope === "clip") {
    return {
      openMediaNoteTasks: payload.openTasks,
      openMediaNoteTaskCount: payload.openCount,
      doneMediaNoteTaskCount: payload.doneCount,
    };
  }
  if (scope === "selection") {
    return {
      selectedOpenMediaNoteTasks: payload.openTasks,
      selectedOpenMediaNoteTaskCount: payload.openCount,
      selectedDoneMediaNoteTaskCount: payload.doneCount,
    };
  }
  return {
    openTasks: payload.openTasks,
    openCount: payload.openCount,
    doneCount: payload.doneCount,
  };
}

function sanitizeClip(
  clip: Clip,
  opts?: {
    cueOffset?: number;
    cueLimit?: number;
    /** Include full canvas program (clip/selection inspect). Skim keeps length only. */
    includeCanvasCode?: boolean;
    mediaNotes?: string;
  },
): Record<string, unknown> {
  const keyed = keyedDetails(clip);
  const cueOffset = Math.max(0, opts?.cueOffset ?? 0);
  const cueLimit = Math.max(1, opts?.cueLimit ?? DEFAULT_CUE_LIMIT);
  const cues = clip.caption?.cues ?? [];
  const cueSlice = cues.slice(cueOffset, cueOffset + cueLimit);

  return {
    id: clip.id,
    kind: clip.kind,
    startMs: clip.startMs,
    durationMs: clip.durationMs,
    inMs: clip.inMs,
    outMs: clip.outMs,
    mediaId: clip.mediaId,
    canvasAssetId: clip.canvasAssetId,
    mediaNotes: pendingNotesText(opts?.mediaNotes),
    ...pendingNoteFields(opts?.mediaNotes, "clip"),
    stickerId: clip.stickerId,
    stickerStyle: clip.stickerStyle,
    transform: clip.transform
      ? {
          x: clip.transform.x.staticValue,
          y: clip.transform.y.staticValue,
          scaleX: clip.transform.scaleX.staticValue,
          scaleY: clip.transform.scaleY.staticValue,
          rotation: clip.transform.rotation.staticValue,
          uniformScale: clip.transform.uniformScale,
        }
      : undefined,
    opacity: clip.opacity?.staticValue,
    blendMode: clip.blendMode,
    text: clip.text ? summarizeTextProps(clip.text) : undefined,
    animation: clip.animation ?? null,
    audio: clip.audio
      ? {
          volumeDb: clip.audio.volumeDb?.staticValue ?? 0,
          fadeInMs: clip.audio.fadeInMs ?? 0,
          fadeOutMs: clip.audio.fadeOutMs ?? 0,
          pitchSemitones: clip.audio.pitchSemitones ?? 0,
        }
      : undefined,
    adjust: clip.adjust
      ? {
          brightness: clip.adjust.brightness?.staticValue ?? 0,
          contrast: clip.adjust.contrast?.staticValue ?? 0,
          saturation: clip.adjust.saturation?.staticValue ?? 0,
          hue: clip.adjust.hue?.staticValue ?? 0,
        }
      : undefined,
    filter: clip.filter
      ? {
          lutId: clip.filter.lutId,
          strength: clip.filter.strength?.staticValue ?? 1,
          category: clip.filter.category,
        }
      : undefined,
    effect: clip.effect
      ? {
          effectId: clip.effect.effectId,
          intensity: clip.effect.intensity?.staticValue ?? 1,
        }
      : undefined,
    transition: clip.transition
      ? {
          presetId: clip.transition.presetId,
          durationMs: clip.transition.durationMs,
          direction: clip.transition.direction,
          intensity: clip.transition.intensity,
        }
      : undefined,
    canvas: clip.canvas
      ? {
          name: clip.canvas.name,
          category: clip.canvas.category,
          presetId: clip.canvas.presetId,
          params: clip.canvas.params,
          codeLength: clip.canvas.code.length,
          ...(opts?.includeCanvasCode ? { code: clip.canvas.code } : {}),
          runtimeError: clip.canvas.runtimeError ?? null,
        }
      : undefined,
    removeBg: clip.removeBg
      ? { enabled: clip.removeBg.enabled }
      : undefined,
    masksEnabled: clip.masksEnabled,
    maskCount: clip.masks?.length,
    speed: clip.speed,
    reversed: clip.reversed,
    muteAudio: clip.muteAudio,
    caption: clip.caption
      ? {
          cueCount: cues.length,
          cueOffset,
          cueLimit,
          cuesTruncated: cueOffset + cueSlice.length < cues.length,
          cues: cueSlice.map(summarizeCue),
          position: clip.caption.position,
          offsetX: clip.caption.offsetX,
          offsetY: clip.caption.offsetY,
          wrapWidth: clip.caption.wrapWidth,
          speed: clip.caption.speed,
          display: clip.caption.display,
          style: summarizeTextProps({
            content: "",
            ...clip.caption.style,
          }),
        }
      : undefined,
    captionCueCount: cues.length,
    keyedPaths: keyed.map((k) => k.path),
    keyframes: keyed,
  };
}

export async function executeInspect(
  input: Record<string, unknown>,
): Promise<ToolResult> {
  const kind = typeof input.kind === "string" ? input.kind : "selection";
  const state = getEditorStore();
  const project = state.project;
  const cueOffset =
    typeof input.cueOffset === "number" && Number.isFinite(input.cueOffset)
      ? Math.max(0, Math.floor(input.cueOffset))
      : 0;
  const cueLimit =
    typeof input.cueLimit === "number" && Number.isFinite(input.cueLimit)
      ? Math.max(1, Math.min(200, Math.floor(input.cueLimit)))
      : DEFAULT_CUE_LIMIT;

  if (kind === "selection") {
    const ids = state.selectedClipIds.length
      ? state.selectedClipIds
      : state.selectedClipId
        ? [state.selectedClipId]
        : [];
    const clips = ids
      .map((id) => {
        const found = findClip(project.tracks, id);
        if (!found) return null;
        return {
          trackId: found.track.id,
          trackType: found.track.type,
          locked: found.track.locked,
          hidden: found.track.hidden,
          clip: sanitizeClip(found.clip, {
            cueOffset,
            cueLimit,
            includeCanvasCode: true,
            mediaNotes: notesForClip(project, found.clip),
          }),
        };
      })
      .filter(Boolean);
    const selectedMediaId = state.selectedMediaId;
    const selectedMediaNotes = selectedMediaId
      ? (project.mediaIndex.find((m) => m.id === selectedMediaId)?.notes ??
        (project.canvasIndex ?? []).find((c) => c.id === selectedMediaId)
          ?.notes)
      : undefined;
    return {
      ok: true,
      summary: `Selection: ${ids.length} clip(s)`,
      data: {
        kind,
        clipIds: ids,
        clips,
        selectedMediaId,
        ...(selectedMediaNotes
          ? {
              selectedMediaNotes: pendingNotesText(selectedMediaNotes),
              ...pendingNoteFields(selectedMediaNotes, "selection"),
            }
          : {}),
      },
    };
  }

  if (kind === "clip") {
    const clipId = typeof input.clipId === "string" ? input.clipId : "";
    if (!clipId) {
      return {
        ok: false,
        summary: "Missing clipId",
        data: { error: "missing_clipId" },
      };
    }
    const found = findClip(project.tracks, clipId);
    if (!found) {
      return {
        ok: false,
        summary: `Clip not found: ${clipId}`,
        data: { error: "clip_not_found", clipId },
      };
    }
    return {
      ok: true,
      summary: `Got clip ${clipId}`,
      data: {
        kind,
        trackId: found.track.id,
        trackType: found.track.type,
        locked: found.track.locked,
        hidden: found.track.hidden,
        clip: sanitizeClip(found.clip, {
          cueOffset,
          cueLimit,
          includeCanvasCode: true,
          mediaNotes: notesForClip(project, found.clip),
        }),
      },
    };
  }

  if (kind === "project") {
    const canvas = resolveProjectCanvas(project);
    return {
      ok: true,
      summary: "Project spec",
      data: {
        kind,
        id: project.id,
        title: project.title,
        width: project.width,
        height: project.height,
        fps: project.fps,
        aspectRatio: project.aspectRatio,
        resolutionMode: project.resolutionMode,
        colorSpace: project.colorSpace,
        durationMs: timelineDurationMs(project.tracks),
        playheadMs: project.playheadMs,
        canvasWidth: canvas.canvasWidth,
        canvasHeight: canvas.canvasHeight,
        canvasOffsetX: canvas.offsetX,
        canvasOffsetY: canvas.offsetY,
        coordSpace: canvas.coordSpace,
        safeZone: canvas.safeZone,
        aspectMatched: canvas.aspectMatched,
        ...(project.notes?.trim()
          ? {
              notes: pendingNotesText(project.notes),
              ...pendingNoteFields(project.notes, "media"),
            }
          : {}),
      },
    };
  }

  if (kind === "playhead") {
    return {
      ok: true,
      summary: `Playhead ${Math.round(project.playheadMs)}ms`,
      data: { kind, playheadMs: project.playheadMs },
    };
  }

  if (kind === "skim") {
    const centerMs =
      typeof input.centerMs === "number" && Number.isFinite(input.centerMs)
        ? input.centerMs
        : project.playheadMs;
    const windowMs =
      typeof input.windowMs === "number" && Number.isFinite(input.windowMs)
        ? Math.max(1000, input.windowMs)
        : undefined;
    const selectedIds = new Set(
      state.selectedClipIds.length
        ? state.selectedClipIds
        : state.selectedClipId
          ? [state.selectedClipId]
          : [],
    );
    const mediaNameById = new Map(
      project.mediaIndex.map((m) => [m.id, m.name] as const),
    );
    const skim = buildTimelineSkim({
      tracks: project.tracks,
      centerMs,
      windowMs,
      selectedIds,
      mediaNameById,
    });
    return {
      ok: true,
      summary: `Skim @ ${Math.round(centerMs)}ms`,
      data: { kind, centerMs, windowMs: windowMs ?? 12_000, tracks: skim },
    };
  }

  if (kind === "track") {
    const trackId = typeof input.trackId === "string" ? input.trackId : "";
    if (!trackId) {
      return {
        ok: false,
        summary: "Missing trackId",
        data: { error: "missing_trackId" },
      };
    }
    const track = project.tracks.find((t) => t.id === trackId);
    if (!track) {
      return {
        ok: false,
        summary: `Track not found: ${trackId}`,
        data: { error: "track_not_found", trackId },
      };
    }
    return {
      ok: true,
      summary: `Track ${trackId}: ${track.clips.length} clip(s)`,
      data: {
        kind,
        id: track.id,
        type: track.type,
        locked: track.locked,
        hidden: track.hidden,
        muted: track.muted,
        solo: track.solo,
        clips: track.clips.map((c) =>
          sanitizeClip(c, { cueOffset, cueLimit }),
        ),
      },
    };
  }

  if (kind === "transitions") {
    const manifest = await loadTransitionManifest();
    const transitions = manifest.transitions.map((t) => ({
      id: t.id,
      name: t.name,
      category: t.category,
      defaultDurationMs: t.defaultDurationMs,
      direction: t.direction,
      tags: t.tags,
    }));
    return {
      ok: true,
      summary: `${transitions.length} transitions`,
      data: { kind, transitions },
    };
  }

  if (kind === "filters") {
    const manifest = await loadFilterManifest();
    const filters = manifest.filters.map((f) => ({
      id: f.id,
      name: f.name,
      category: f.category,
      tags: f.tags,
    }));
    return {
      ok: true,
      summary: `${filters.length} filters`,
      data: { kind, filters },
    };
  }

  if (kind === "effects") {
    const manifest = await loadEffectManifest();
    const effects = manifest.effects.map((e) => ({
      id: e.id,
      name: e.name,
      category: e.category,
      defaultDurationMs: e.defaultDurationMs,
      tags: e.tags,
    }));
    return {
      ok: true,
      summary: `${effects.length} effects`,
      data: { kind, effects },
    };
  }

  if (kind === "media") {
    const media = project.mediaIndex.map((m) => ({
      id: m.id,
      name: m.name,
      kind: m.kind,
      durationMs: m.durationMs,
      width: m.width,
      height: m.height,
      hasAudio: m.hasAudio,
      hasTranscript: Boolean(m.transcriptPath),
      fps: undefined as number | undefined,
      favorite: m.favorite,
      importStatus: m.importStatus,
      hasNotes: Boolean(m.notes?.trim()),
      ...pendingNoteFields(m.notes, "media"),
    }));
    const canvases = (project.canvasIndex ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      kind: "canvas" as const,
      durationMs: c.durationMs,
      category: c.category,
      favorite: c.favorite,
      blendMode: c.blendMode,
      hasNotes: Boolean(c.notes?.trim()),
      ...pendingNoteFields(c.notes, "media"),
    }));
    const assets = [...media, ...canvases];
    return {
      ok: true,
      summary: `${assets.length} media assets`,
      data: { kind, media: assets },
    };
  }

  return {
    ok: false,
    summary: `Unknown inspect kind: ${kind}`,
    data: {
      error: "unknown_kind",
      kind,
      allowed: [
        "selection",
        "clip",
        "project",
        "playhead",
        "skim",
        "track",
        "transitions",
        "filters",
        "effects",
        "media",
      ],
    },
  };
}
