const crypto = require("node:crypto");
const { BrowserWindow } = require("electron");

/** @type {Map<string, { resolve: (v: unknown) => void, reject: (e: Error) => void, timer: NodeJS.Timeout }>} */
const pending = new Map();

/** @type {Array<{ name: string, description: string, inputSchema: Record<string, unknown> }> | null} */
let announcedTools = null;

/** @type {WeakSet<Electron.WebContents>} */
const readyRenderers = new WeakSet();

const DEFAULT_TIMEOUT_MS = 15_000;
const LONG_TIMEOUT_MS = 60_000;

const LONG_TOOLS = new Set([
  "capture_storyboard",
  "capture_frame",
  "skill_run",
  "stage_capture",
  "audio_analyze",
  "import_media",
  "render_preview",
]);

/**
 * Prefer focused window with a live editor; else first non-destroyed window.
 * @returns {Electron.BrowserWindow | null}
 */
function getTargetWindow() {
  const focused = BrowserWindow.getFocusedWindow();
  if (focused && !focused.isDestroyed() && !focused.webContents.isDestroyed()) {
    return focused;
  }
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
      return win;
    }
  }
  return null;
}

/**
 * @param {string} toolName
 */
function timeoutForTool(toolName) {
  return LONG_TOOLS.has(toolName) ? LONG_TIMEOUT_MS : DEFAULT_TIMEOUT_MS;
}

/**
 * @param {unknown} tools
 */
function setAnnouncedTools(tools) {
  if (!Array.isArray(tools)) {
    announcedTools = null;
    return;
  }
  announcedTools = tools
    .filter(
      (t) =>
        t &&
        typeof t === "object" &&
        typeof t.name === "string" &&
        typeof t.description === "string" &&
        t.inputSchema &&
        typeof t.inputSchema === "object",
    )
    .map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema,
    }));
}

function getAnnouncedTools() {
  return announcedTools;
}

/**
 * @param {Electron.WebContents} contents
 */
function markRendererReady(contents) {
  readyRenderers.add(contents);
}

/**
 * @param {string} toolName
 * @param {Record<string, unknown>} args
 * @returns {Promise<unknown>}
 */
function invokeRendererTool(toolName, args) {
  const win = getTargetWindow();
  if (!win) {
    return Promise.reject(
      new Error(
        "No IndieCut editor window is open. Open a project in the desktop app and try again.",
      ),
    );
  }
  if (!readyRenderers.has(win.webContents)) {
    return Promise.reject(
      new Error(
        "Editor is still loading. Wait until IndieCut finishes opening the project, then retry.",
      ),
    );
  }

  const id = crypto.randomUUID();
  const timeoutMs = timeoutForTool(toolName);

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(
        new Error(
          `MCP tool '${toolName}' timed out after ${Math.round(timeoutMs / 1000)}s`,
        ),
      );
    }, timeoutMs);

    pending.set(id, { resolve, reject, timer });
    win.webContents.send("mcp:invoke", {
      id,
      toolName,
      args: args && typeof args === "object" ? args : {},
    });
  });
}

/**
 * @param {{ id: string, result?: unknown, error?: string }} payload
 */
function handleInvokeResult(payload) {
  if (!payload || typeof payload.id !== "string") return;
  const entry = pending.get(payload.id);
  if (!entry) return;
  clearTimeout(entry.timer);
  pending.delete(payload.id);
  if (typeof payload.error === "string" && payload.error) {
    entry.reject(new Error(payload.error));
    return;
  }
  entry.resolve(payload.result);
}

function clearPending(reason) {
  for (const [id, entry] of pending) {
    clearTimeout(entry.timer);
    entry.reject(new Error(reason || "MCP bridge closed"));
    pending.delete(id);
  }
}

module.exports = {
  getTargetWindow,
  setAnnouncedTools,
  getAnnouncedTools,
  markRendererReady,
  invokeRendererTool,
  handleInvokeResult,
  clearPending,
  DEFAULT_TIMEOUT_MS,
  LONG_TIMEOUT_MS,
};
