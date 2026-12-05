import { interruptMcpControl } from "../ai/mcp/mcpControl";
import { useEditorStore } from "../store/editorStore";
import "./McpControlBanner.css";

export function McpControlBanner() {
  const active = useEditorStore((s) => s.mcpControlActive);
  const interrupted = useEditorStore((s) => s.mcpControlInterrupted);

  if (!active && !interrupted) return null;

  if (interrupted) {
    return (
      <div
        className="mcp-control-banner mcp-control-banner--paused"
        role="status"
      >
        <span className="mcp-control-banner__text">
          You took control — agent paused
        </span>
      </div>
    );
  }

  return (
    <div className="mcp-control-banner" role="status">
      <span className="mcp-control-banner__text">
        External agent is controlling the timeline
      </span>
      <button
        type="button"
        className="mcp-control-banner__interrupt"
        onClick={() => interruptMcpControl()}
      >
        Interrupt
      </button>
    </div>
  );
}
