import type { ToolResult } from "../tools/types";
import { isToolResult, readAgentJsonFile } from "./readAgentJsonFile";

function suppliedOpsKeys(input: Record<string, unknown>): string[] {
  return (["ops", "opsJson", "opsFile"] as const).filter(
    (key) => input[key] !== undefined,
  );
}

/** True when the caller supplied a batch via `ops`, `opsJson`, or `opsFile`. */
export function hasOpsInput(input: Record<string, unknown>): boolean {
  return suppliedOpsKeys(input).length > 0;
}

function parseOpsArray(ops: unknown): unknown[] | ToolResult {
  if (!Array.isArray(ops) || ops.length === 0) {
    return {
      ok: false,
      summary: "ops must be a non-empty array",
      data: { error: "invalid_ops" },
    };
  }
  return ops;
}

function parseOpsJson(opsJson: unknown): unknown | ToolResult {
  if (typeof opsJson !== "string") {
    return {
      ok: false,
      summary: "opsJson must be a JSON array string",
      data: { error: "invalid_ops_json" },
    };
  }
  try {
    return JSON.parse(opsJson) as unknown;
  } catch (err) {
    return {
      ok: false,
      summary: `opsJson is not valid JSON: ${err instanceof Error ? err.message : String(err)}`,
      data: { error: "invalid_ops_json" },
    };
  }
}

/**
 * Resolve a batch op list from `ops` (array) or `opsJson` (JSON array string).
 * `opsFile` is resolved by `resolveOpsInputAsync`.
 */
export function resolveOpsInput(
  input: Record<string, unknown>,
): unknown[] | ToolResult {
  const keys = suppliedOpsKeys(input);
  if (keys.length > 1) {
    return {
      ok: false,
      summary: "Pass only one of ops, opsJson, or opsFile",
      data: { error: "ops_conflict" },
    };
  }
  if (input.opsFile !== undefined) {
    return {
      ok: false,
      summary: "opsFile must be resolved asynchronously",
      data: { error: "ops_file_async" },
    };
  }

  let ops: unknown = input.ops;
  if (input.opsJson !== undefined) {
    const parsed = parseOpsJson(input.opsJson);
    if (
      parsed &&
      typeof parsed === "object" &&
      !Array.isArray(parsed) &&
      "ok" in parsed &&
      (parsed as ToolResult).ok === false
    ) {
      return parsed as ToolResult;
    }
    ops = parsed;
  }
  return parseOpsArray(ops);
}

export async function resolveOpsInputAsync(
  input: Record<string, unknown>,
): Promise<unknown[] | ToolResult> {
  const keys = suppliedOpsKeys(input);
  if (keys.length > 1) {
    return {
      ok: false,
      summary: "Pass only one of ops, opsJson, or opsFile",
      data: { error: "ops_conflict" },
    };
  }
  if (input.opsFile === undefined) return resolveOpsInput(input);
  if (typeof input.opsFile !== "string") {
    return {
      ok: false,
      summary: "opsFile must be a path string",
      data: { error: "invalid_ops_file" },
    };
  }
  const parsed = await readAgentJsonFile(input.opsFile);
  if (isToolResult(parsed)) return parsed;
  if (Array.isArray(parsed)) return parseOpsArray(parsed);
  if (parsed && typeof parsed === "object" && Array.isArray((parsed as { ops?: unknown }).ops)) {
    return parseOpsArray((parsed as { ops: unknown[] }).ops);
  }
  return {
    ok: false,
    summary: "opsFile must contain a JSON array of ops, or { ops: [...] }",
    data: { error: "invalid_ops_file" },
  };
}
