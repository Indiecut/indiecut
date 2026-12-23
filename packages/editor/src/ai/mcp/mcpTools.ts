import type { IndieCutMcpToolDef } from "@indiecut/platform";
import { getLiveCatalogBuildOpts } from "../catalog/buildCatalog";
import { getRegisteredTools } from "../protocol/tools";
import {
  executeCaptureFrameAt,
  executeCaptureStoryboard,
} from "../tools/captureTools";
import { executeRenderPreview } from "../tools/renderPreview";
import {
  commitMutationBatch,
  createMutationBatch,
} from "../tools/mutationBatch";
import type { ToolResult } from "../tools/types";
import {
  beginMcpControl,
  endMcpControl,
  mcpBusyGuardError,
} from "./mcpControl";

function mcpProtocolTools() {
  return getRegisteredTools(getLiveCatalogBuildOpts());
}

const CAPTURE_FRAME_DEF: IndieCutMcpToolDef = {
  name: "capture_frame",
  description:
    "VERIFY a single moment: seek compositor to atMs, capture downscaled JPEG of the active canvas (no letterbox bars), restore playhead. Captions render. Times in ms. For several moments or animation ranges use capture_storyboard (timesMs or a range) — one image instead of many.",
  inputSchema: {
    type: "object",
    properties: {
      atMs: {
        type: "number",
        description: "Absolute timeline time in milliseconds",
      },
      maxWidth: {
        type: "number",
        description: "Long-edge px. Default 640, max 1024.",
      },
      quality: {
        type: "number",
        description: "JPEG quality 0.1–1. Default 0.65.",
      },
    },
    required: ["atMs"],
    additionalProperties: false,
  },
};

const CAPTURE_STORYBOARD_DEF: IndieCutMcpToolDef = {
  name: "capture_storyboard",
  description:
    "VERIFY animation/transitions or several moments: one timestamped contact-sheet JPEG of either explicit timesMs (any times, max 9) or N evenly spaced frames over [startMs, endMs] (default 4, max 9). Times in ms. Crops to active canvas (no letterbox bars).",
  inputSchema: {
    type: "object",
    properties: {
      timesMs: {
        type: "array",
        items: { type: "number" },
        minItems: 1,
        maxItems: 9,
        description:
          "Explicit timeline times in ms (1-9). When set, startMs/endMs/frames are ignored.",
      },
      startMs: { type: "number" },
      endMs: { type: "number" },
      frames: {
        type: "number",
        description: "Number of frames (default 4, max 9)",
      },
      maxWidth: {
        type: "number",
        description: "Total grid width in px. Default 640.",
      },
      quality: { type: "number" },
    },
    additionalProperties: false,
  },
};

const RENDER_PREVIEW_DEF: IndieCutMcpToolDef = {
  name: "render_preview",
  description:
    "VERIFY timing, audio mix, and picture together: compact audioMix peaks/overlaps, a 4-frame storyboard, and optional draft 720P encode when encode:true. Pass startMs/endMs to check a range. Default is fast (no encode).",
  inputSchema: {
    type: "object",
    properties: {
      startMs: { type: "number" },
      endMs: { type: "number" },
      encode: {
        type: "boolean",
        description: "When true, write a draft MP4 under app support /mcp-preview.",
      },
    },
    additionalProperties: false,
  },
};

export type McpContentBlock =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string };

export type McpCallResult = {
  content: McpContentBlock[];
  isError?: boolean;
};

/** Tool definitions announced to Electron main for MCP ListTools. */
export function getMcpToolDefinitions(): IndieCutMcpToolDef[] {
  const protocol = mcpProtocolTools().map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: t.input_schema,
  }));
  return [...protocol, CAPTURE_FRAME_DEF, CAPTURE_STORYBOARD_DEF, RENDER_PREVIEW_DEF];
}

function toolResultToMcp(result: ToolResult): McpCallResult {
  if (result.contentBlocks && result.contentBlocks.length > 0) {
    const content: McpContentBlock[] = result.contentBlocks.map((block) => {
      if (block.type === "image") {
        return {
          type: "image",
          data: block.source.data,
          mimeType: block.source.media_type,
        };
      }
      return { type: "text", text: block.text };
    });
    if (!result.ok) {
      return { content, isError: true };
    }
    return { content };
  }

  const payload = {
    ok: result.ok,
    summary: result.summary,
    data: result.data,
    mutated: result.mutated ?? false,
  };
  return {
    content: [{ type: "text", text: JSON.stringify(payload) }],
    isError: result.ok ? undefined : true,
  };
}

/**
 * Execute one MCP tool against the live editor store.
 * Mutating protocol tools share one MutationBatch → one Undo entry.
 */
export async function dispatchMcpTool(
  toolName: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<McpCallResult> {
  const busy = mcpBusyGuardError();
  if (busy) {
    return {
      content: [{ type: "text", text: busy }],
      isError: true,
    };
  }

  beginMcpControl();
  try {
    if (toolName === "capture_frame") {
      return toolResultToMcp(await executeCaptureFrameAt(args, signal));
    }
    if (toolName === "capture_storyboard") {
      return toolResultToMcp(await executeCaptureStoryboard(args, signal));
    }
    if (toolName === "render_preview") {
      return toolResultToMcp(await executeRenderPreview(args, signal));
    }
    const tools = mcpProtocolTools();
    const tool = tools.find((t) => t.name === toolName);
    if (!tool) {
      return {
        content: [
          {
            type: "text",
            text: `Unknown tool '${toolName}'. Call tools/list or use inspect / timeline_edit / document_patch.`,
          },
        ],
        isError: true,
      };
    }

    const batch = createMutationBatch();
    try {
      const result = await tool.handler(args ?? {}, { batch, signal });
      if (tool.mutates && result.ok && batch.dirty) {
        commitMutationBatch(batch);
      }
      return toolResultToMcp(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: "text", text: message }],
        isError: true,
      };
    }
  } finally {
    endMcpControl();
  }
}
