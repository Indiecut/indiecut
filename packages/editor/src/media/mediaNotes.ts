import type { CanvasAssetRef, MediaAssetRef, ProjectDocument } from "../project/types";
import { getEditorStore } from "../store/editorStore";

export const MEDIA_NOTES_MAX = 16_000;

export type MediaNotesSource = "media" | "canvas";

export type MediaNoteTask = {
  index: number;
  text: string;
  done: boolean;
};

export type MediaNotesAsset = {
  id: string;
  name: string;
  source: MediaNotesSource;
  kind: string;
  notes: string;
  hasNotes: boolean;
  tasks: MediaNoteTask[];
  openTasks: string[];
  doneTasks: string[];
  openCount: number;
  doneCount: number;
};

export type MediaNotesStatus = "pending" | "completed" | "all";

export function parseMediaNotesStatus(raw: unknown): MediaNotesStatus {
  if (raw === "completed" || raw === "done") return "completed";
  if (raw === "all") return "all";
  return "pending";
}

const CHECKBOX_LINE =
  /^\s*(?:[-*]|\d+[.)])\s*\[([ xX])\]\s*(.*)$/;
const BULLET_LINE = /^\s*(?:[-*]|\d+[.)])\s+(.*)$/;

function taskKey(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Split freeform notes into a checklist. Unchecked items are still to do. */
export function parseMediaNoteTasks(raw: unknown): MediaNoteTask[] {
  if (typeof raw !== "string") return [];
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const tasks: MediaNoteTask[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const checkbox = trimmed.match(CHECKBOX_LINE);
    if (checkbox) {
      const text = checkbox[2]!.trim();
      if (!text) continue;
      tasks.push({
        index: tasks.length,
        text,
        done: checkbox[1] !== " ",
      });
      continue;
    }
    const bullet = trimmed.match(BULLET_LINE);
    if (bullet) {
      const text = bullet[1]!.trim();
      if (!text) continue;
      tasks.push({ index: tasks.length, text, done: false });
      continue;
    }
    tasks.push({ index: tasks.length, text: trimmed, done: false });
  }
  return tasks;
}

export function formatMediaNoteTasks(tasks: MediaNoteTask[]): string | undefined {
  const lines = tasks
    .map((task) => {
      const text = task.text.trim();
      if (!text) return null;
      return `- [${task.done ? "x" : " "}] ${text}`;
    })
    .filter((line): line is string => Boolean(line));
  if (lines.length === 0) return undefined;
  const text = lines.join("\n");
  return text.length > MEDIA_NOTES_MAX ? text.slice(0, MEDIA_NOTES_MAX) : text;
}

export function notesTaskSummary(notes: string | undefined): {
  tasks: MediaNoteTask[];
  openTasks: string[];
  doneTasks: string[];
} {
  const tasks = parseMediaNoteTasks(notes);
  return {
    tasks,
    openTasks: tasks.filter((t) => !t.done).map((t) => t.text),
    doneTasks: tasks.filter((t) => t.done).map((t) => t.text),
  };
}

export function normalizeMediaNotes(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  return formatMediaNoteTasks(parseMediaNoteTasks(raw));
}

export function findBinNotesAsset(
  project: ProjectDocument,
  assetId: string,
):
  | { source: "media"; asset: MediaAssetRef }
  | { source: "canvas"; asset: CanvasAssetRef }
  | null {
  const media = project.mediaIndex.find((m) => m.id === assetId);
  if (media) return { source: "media", asset: media };
  const canvas = (project.canvasIndex ?? []).find((c) => c.id === assetId);
  if (canvas) return { source: "canvas", asset: canvas };
  return null;
}

export function notesForClip(
  project: ProjectDocument,
  clip: { mediaId?: string; canvasAssetId?: string },
): string | undefined {
  if (clip.mediaId) {
    const media = project.mediaIndex.find((m) => m.id === clip.mediaId);
    return media?.notes;
  }
  if (clip.canvasAssetId) {
    const canvas = (project.canvasIndex ?? []).find(
      (c) => c.id === clip.canvasAssetId,
    );
    return canvas?.notes;
  }
  return undefined;
}

function toNotesAsset(
  source: MediaNotesSource,
  asset: MediaAssetRef | CanvasAssetRef,
): MediaNotesAsset {
  const notes = asset.notes ?? "";
  const summary = notesTaskSummary(notes);
  return {
    id: asset.id,
    name: asset.name,
    source,
    kind: source === "canvas" ? "canvas" : (asset as MediaAssetRef).kind,
    notes,
    hasNotes: Boolean(notes.trim()),
    ...summary,
    openCount: summary.openTasks.length,
    doneCount: summary.doneTasks.length,
  };
}

export function mediaNotesPayload(notes: string | undefined): {
  notes: string;
  tasks: MediaNoteTask[];
  openTasks: string[];
  doneTasks: string[];
  openCount: number;
  doneCount: number;
} | undefined {
  if (!notes?.trim()) return undefined;
  const summary = notesTaskSummary(notes);
  return {
    notes,
    ...summary,
    openCount: summary.openTasks.length,
    doneCount: summary.doneTasks.length,
  };
}

export function filterMediaNotesAsset(
  item: MediaNotesAsset,
  status: MediaNotesStatus,
): MediaNotesAsset {
  if (status === "all") return item;
  if (status === "completed") {
    return {
      ...item,
      notes: formatMediaNoteTasks(item.tasks.filter((t) => t.done)) ?? "",
      tasks: item.tasks.filter((t) => t.done),
      openTasks: [],
    };
  }
  return {
    ...item,
    notes: formatMediaNoteTasks(item.tasks.filter((t) => !t.done)) ?? "",
    tasks: item.tasks.filter((t) => !t.done),
    doneTasks: [],
  };
}

function itemMatchesStatus(item: MediaNotesAsset, status: MediaNotesStatus): boolean {
  if (status === "completed") return item.doneCount > 0;
  if (status === "all") return item.hasNotes;
  return item.openCount > 0;
}

export function listMediaNotes(opts?: {
  mediaId?: string;
  withNotesOnly?: boolean;
  status?: MediaNotesStatus;
}): MediaNotesAsset[] {
  const project = getEditorStore().project;
  const mediaId = opts?.mediaId?.trim();
  const status = opts?.status ?? "all";
  const rows: MediaNotesAsset[] = [
    ...project.mediaIndex.map((m) => toNotesAsset("media", m)),
    ...(project.canvasIndex ?? []).map((c) => toNotesAsset("canvas", c)),
  ];
  const filtered = mediaId ? rows.filter((r) => r.id === mediaId) : rows;
  const withNotes = opts?.withNotesOnly
    ? filtered.filter((r) => itemMatchesStatus(r, status))
    : filtered;
  return withNotes.map((item) => filterMediaNotesAsset(item, status));
}

export function readMediaNotes(
  mediaId?: string,
  opts?: { status?: MediaNotesStatus },
): {
  ok: true;
  status: MediaNotesStatus;
  items: MediaNotesAsset[];
} | { ok: false; error: string; mediaId?: string } {
  const status = opts?.status ?? "pending";
  const id = mediaId?.trim();
  if (id) {
    const found = findBinNotesAsset(getEditorStore().project, id);
    if (!found) return { ok: false, error: "unknown_media", mediaId: id };
    return {
      ok: true,
      status,
      items: [filterMediaNotesAsset(toNotesAsset(found.source, found.asset), status)],
    };
  }
  const selected = getEditorStore().selectedMediaId;
  if (selected && findBinNotesAsset(getEditorStore().project, selected)) {
    return readMediaNotes(selected, { status });
  }
  return {
    ok: true,
    status,
    items: listMediaNotes({ withNotesOnly: true, status }),
  };
}

export function writeMediaNotes(
  mediaId: string,
  notes: unknown,
):
  | { ok: true; item: MediaNotesAsset }
  | { ok: false; error: string; mediaId?: string } {
  const id = mediaId.trim();
  if (!id) return { ok: false, error: "missing_mediaId" };
  const store = getEditorStore();
  const found = findBinNotesAsset(store.project, id);
  if (!found) return { ok: false, error: "unknown_media", mediaId: id };
  const next = normalizeMediaNotes(notes);
  if (found.source === "media") {
    store.patchMediaAsset(id, { notes: next });
  } else {
    store.patchCanvasAsset(id, { notes: next });
  }
  const updated = findBinNotesAsset(getEditorStore().project, id);
  if (!updated) return { ok: false, error: "unknown_media", mediaId: id };
  return { ok: true, item: toNotesAsset(updated.source, updated.asset) };
}

function resolveCompleteTargets(
  tasks: MediaNoteTask[],
  opts: { tasks?: unknown; indexes?: unknown },
):
  | { ok: true; indexes: number[] }
  | { ok: false; error: string; missing?: string[] } {
  const open = tasks.filter((t) => !t.done);
  if (open.length === 0) {
    return { ok: false, error: "no_open_tasks" };
  }

  const indexes = new Set<number>();
  if (Array.isArray(opts.indexes)) {
    for (const raw of opts.indexes) {
      if (typeof raw !== "number" || !Number.isFinite(raw)) continue;
      const index = Math.floor(raw);
      if (index < 0 || index >= tasks.length) {
        return { ok: false, error: "invalid_index", missing: [String(raw)] };
      }
      indexes.add(index);
    }
  }

  const requested = Array.isArray(opts.tasks)
    ? opts.tasks
        .filter((t): t is string => typeof t === "string")
        .map((t) => t.trim())
        .filter(Boolean)
    : [];
  const missing: string[] = [];
  for (const text of requested) {
    const key = taskKey(text);
    const match =
      tasks.find((t) => taskKey(t.text) === key) ??
      open.find(
        (t) =>
          taskKey(t.text).includes(key) || key.includes(taskKey(t.text)),
      );
    if (!match) missing.push(text);
    else indexes.add(match.index);
  }
  if (missing.length > 0) {
    return { ok: false, error: "unknown_task", missing };
  }

  const hasSelector =
    Array.isArray(opts.indexes) || requested.length > 0;
  if (!hasSelector) {
    for (const task of open) indexes.add(task.index);
  }
  if (indexes.size === 0) {
    return { ok: false, error: "no_matching_tasks" };
  }
  return { ok: true, indexes: [...indexes].sort((a, b) => a - b) };
}

/** Mark checklist items done so later turns only see remaining open tasks. */
export function completeMediaNoteTasks(
  mediaId: string | undefined,
  opts: { tasks?: unknown; indexes?: unknown } = {},
):
  | {
      ok: true;
      item: MediaNotesAsset;
      completed: string[];
      openTasks: string[];
    }
  | { ok: false; error: string; mediaId?: string; missing?: string[]; openTasks?: string[] } {
  const store = getEditorStore();
  const id = mediaId?.trim() || store.selectedMediaId?.trim() || "";
  if (!id) return { ok: false, error: "missing_mediaId" };
  const found = findBinNotesAsset(store.project, id);
  if (!found) return { ok: false, error: "unknown_media", mediaId: id };

  const current = parseMediaNoteTasks(found.asset.notes);
  if (current.length === 0) {
    return { ok: false, error: "no_notes", mediaId: id };
  }
  const targets = resolveCompleteTargets(current, opts);
  if (!targets.ok) {
    return {
      ok: false,
      error: targets.error,
      mediaId: id,
      missing: targets.missing,
      openTasks: current.filter((t) => !t.done).map((t) => t.text),
    };
  }

  const nextTasks = current.map((task) =>
    targets.indexes.includes(task.index) ? { ...task, done: true } : task,
  );
  const completed = nextTasks
    .filter((task) => targets.indexes.includes(task.index))
    .map((task) => task.text);
  const written = writeMediaNotes(id, formatMediaNoteTasks(nextTasks) ?? "");
  if (!written.ok) return written;
  return {
    ok: true,
    item: written.item,
    completed,
    openTasks: written.item.openTasks,
  };
}

export function snapshotMediaNotes(
  project: ProjectDocument = getEditorStore().project,
): Record<string, string | null> {
  const notes: Record<string, string | null> = {};
  for (const media of project.mediaIndex) {
    notes[media.id] = media.notes ?? null;
  }
  for (const canvas of project.canvasIndex ?? []) {
    notes[canvas.id] = canvas.notes ?? null;
  }
  return notes;
}

export function applyMediaNotesSnapshot(
  notes: Record<string, string | null> | undefined,
): void {
  if (!notes) return;
  const store = getEditorStore();
  for (const media of store.project.mediaIndex) {
    if (!(media.id in notes)) continue;
    const next = notes[media.id] ?? undefined;
    if ((media.notes ?? undefined) === next) continue;
    store.patchMediaAsset(media.id, { notes: next });
  }
  for (const canvas of store.project.canvasIndex ?? []) {
    if (!(canvas.id in notes)) continue;
    const next = notes[canvas.id] ?? undefined;
    if ((canvas.notes ?? undefined) === next) continue;
    store.patchCanvasAsset(canvas.id, { notes: next });
  }
}

export type ProjectNotesState = {
  notes: string;
  hasNotes: boolean;
  tasks: MediaNoteTask[];
  openTasks: string[];
  doneTasks: string[];
  openCount: number;
  doneCount: number;
};

function toProjectNotesState(notes: string | undefined): ProjectNotesState {
  const text = notes ?? "";
  const summary = notesTaskSummary(text);
  return {
    notes: text,
    hasNotes: Boolean(text.trim()),
    ...summary,
    openCount: summary.openTasks.length,
    doneCount: summary.doneTasks.length,
  };
}

function filterProjectNotesState(
  item: ProjectNotesState,
  status: MediaNotesStatus,
): ProjectNotesState {
  if (status === "all") return item;
  if (status === "completed") {
    return {
      ...item,
      notes: formatMediaNoteTasks(item.tasks.filter((t) => t.done)) ?? "",
      tasks: item.tasks.filter((t) => t.done),
      openTasks: [],
    };
  }
  return {
    ...item,
    notes: formatMediaNoteTasks(item.tasks.filter((t) => !t.done)) ?? "",
    tasks: item.tasks.filter((t) => !t.done),
    doneTasks: [],
  };
}

export function readProjectNotes(opts?: { status?: MediaNotesStatus }): {
  ok: true;
  status: MediaNotesStatus;
  item: ProjectNotesState;
} {
  const status = opts?.status ?? "pending";
  return {
    ok: true,
    status,
    item: filterProjectNotesState(
      toProjectNotesState(getEditorStore().project.notes),
      status,
    ),
  };
}

export function writeProjectNotes(notes: unknown): {
  ok: true;
  item: ProjectNotesState;
} {
  const next = normalizeMediaNotes(notes);
  getEditorStore().patchProject({ notes: next });
  return { ok: true, item: toProjectNotesState(getEditorStore().project.notes) };
}

export function completeProjectNoteTasks(
  opts: { tasks?: unknown; indexes?: unknown } = {},
):
  | {
      ok: true;
      item: ProjectNotesState;
      completed: string[];
      openTasks: string[];
    }
  | { ok: false; error: string; missing?: string[]; openTasks?: string[] } {
  const current = parseMediaNoteTasks(getEditorStore().project.notes);
  if (current.length === 0) return { ok: false, error: "no_notes" };
  const targets = resolveCompleteTargets(current, opts);
  if (!targets.ok) {
    return {
      ok: false,
      error: targets.error,
      missing: targets.missing,
      openTasks: current.filter((t) => !t.done).map((t) => t.text),
    };
  }
  const nextTasks = current.map((task) =>
    targets.indexes.includes(task.index) ? { ...task, done: true } : task,
  );
  const completed = nextTasks
    .filter((task) => targets.indexes.includes(task.index))
    .map((task) => task.text);
  const written = writeProjectNotes(formatMediaNoteTasks(nextTasks) ?? "");
  return {
    ok: true,
    item: written.item,
    completed,
    openTasks: written.item.openTasks,
  };
}

export function snapshotProjectNotes(
  project: ProjectDocument = getEditorStore().project,
): string | null {
  return project.notes ?? null;
}

export function applyProjectNotesSnapshot(notes: string | null | undefined): void {
  if (notes === undefined) return;
  const next = notes ?? undefined;
  const store = getEditorStore();
  if ((store.project.notes ?? undefined) === next) return;
  store.patchProject({ notes: next });
}
