import { getPlatform } from "@indiecut/platform";
import { getEditorStore } from "../../store/editorStore";
import type { ToolResult } from "../tools/types";

const MAX_AGENT_JSON_BYTES = 8 * 1024 * 1024;

function isAbsolutePath(filePath: string): boolean {
  return filePath.startsWith("/") || /^[A-Za-z]:[\\/]/.test(filePath);
}

export function resolveAgentFilePath(filePath: string): string | ToolResult {
  const trimmed = filePath.trim();
  if (!trimmed) {
    return {
      ok: false,
      summary: "File path is empty",
      data: { error: "invalid_file_path" },
    };
  }
  if (trimmed.includes("\0")) {
    return {
      ok: false,
      summary: "File path is invalid",
      data: { error: "invalid_file_path" },
    };
  }
  if (isAbsolutePath(trimmed)) return trimmed;
  const projectPath = getEditorStore().project.projectPath;
  if (!projectPath) {
    return {
      ok: false,
      summary: "Open a project before reading a relative JSON path",
      data: { error: "no_project", path: trimmed },
    };
  }
  const root = projectPath.replace(/[/\\]+$/, "");
  const joined = `${root}/${trimmed.replace(/^\.?[/\\]/, "")}`;
  if (joined.split(/[/\\]/).includes("..")) {
    return {
      ok: false,
      summary: "Relative JSON paths cannot contain ..",
      data: { error: "invalid_file_path", path: trimmed },
    };
  }
  return joined;
}

export async function readAgentJsonFile(
  filePath: string,
): Promise<unknown | ToolResult> {
  const resolved = resolveAgentFilePath(filePath);
  if (typeof resolved !== "string") return resolved;
  const bridge = getPlatform();
  if (!bridge?.fs?.readFile) {
    return {
      ok: false,
      summary: "File reads require the desktop editor host",
      data: { error: "fs_unavailable", path: resolved },
    };
  }
  try {
    const bytes = await bridge.fs.readFile(resolved);
    if (bytes.byteLength > MAX_AGENT_JSON_BYTES) {
      return {
        ok: false,
        summary: `JSON file exceeds ${MAX_AGENT_JSON_BYTES} bytes`,
        data: { error: "file_too_large", path: resolved, bytes: bytes.byteLength },
      };
    }
    const text = new TextDecoder().decode(bytes);
    return JSON.parse(text) as unknown;
  } catch (err) {
    return {
      ok: false,
      summary: `Could not read JSON file: ${err instanceof Error ? err.message : String(err)}`,
      data: { error: "file_read_failed", path: resolved },
    };
  }
}

export function isToolResult(value: unknown): value is ToolResult {
  return Boolean(
    value &&
      typeof value === "object" &&
      "ok" in value &&
      (value as ToolResult).ok === false &&
      "summary" in value,
  );
}
