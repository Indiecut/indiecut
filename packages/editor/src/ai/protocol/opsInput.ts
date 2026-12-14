import type { ToolResult } from "../tools/types";

/** True when the caller supplied a batch via `ops` or `opsJson`. */
export function hasOpsInput(input: Record<string, unknown>): boolean {
  return input.ops !== undefined || input.opsJson !== undefined;
}

/**
 * Resolve a batch op list from `ops` (array) or `opsJson` (JSON array string,
 * e.g. file contents passed through by an MCP client). Returns a ToolResult on
 * invalid input.
 */
export function resolveOpsInput(
  input: Record<string, unknown>,
): unknown[] | ToolResult {
  if (input.ops !== undefined && input.opsJson !== undefined) {
    return {
      ok: false,
      summary: "Pass either ops or opsJson, not both",
      data: { error: "ops_conflict" },
    };
  }

  let ops: unknown = input.ops;
  if (input.opsJson !== undefined) {
    if (typeof input.opsJson !== "string") {
      return {
        ok: false,
        summary: "opsJson must be a JSON array string",
        data: { error: "invalid_ops_json" },
      };
    }
    try {
      ops = JSON.parse(input.opsJson);
    } catch (err) {
      return {
        ok: false,
        summary: `opsJson is not valid JSON: ${err instanceof Error ? err.message : String(err)}`,
        data: { error: "invalid_ops_json" },
      };
    }
  }

  if (!Array.isArray(ops) || ops.length === 0) {
    return {
      ok: false,
      summary: "ops must be a non-empty array",
      data: { error: "invalid_ops" },
    };
  }
  return ops;
}
