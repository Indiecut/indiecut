import { getPlatform } from "@indiecut/platform";
import { dispatchMcpTool, getMcpToolDefinitions } from "./mcpTools";

let installed = false;
let unsubscribeInvoke: (() => void) | null = null;

/**
 * Wire Electron MCP invoke channel → editor tool dispatcher.
 * No-op on web (no `platform.mcp`).
 */
export function installMcpBridge(): () => void {
  if (installed) {
    return () => undefined;
  }
  const mcp = getPlatform()?.mcp;
  if (!mcp) {
    return () => undefined;
  }

  installed = true;
  void mcp.announceTools(getMcpToolDefinitions()).catch((err) => {
    console.warn("[indiecut-mcp] announceTools failed", err);
  });

  unsubscribeInvoke = mcp.onInvoke((payload) => {
    void (async () => {
      try {
        const result = await dispatchMcpTool(
          payload.toolName,
          payload.args ?? {},
        );
        await mcp.sendResult({ id: payload.id, result });
      } catch (err) {
        await mcp.sendResult({
          id: payload.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    })();
  });

  return () => {
    unsubscribeInvoke?.();
    unsubscribeInvoke = null;
    installed = false;
  };
}
