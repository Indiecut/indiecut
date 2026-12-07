import { getEditorStore } from "../../store/editorStore";

/** Stable MCP error when the user took timeline control. */
export const MCP_USER_INTERRUPTED_MESSAGE =
  "User interrupted — timeline under user control. Retry when idle.";

export const MCP_EXPORTING_MESSAGE =
  "Editor is currently exporting. Try again when export finishes.";

let inFlight = 0;

/** Test helper — reset control refcount between cases. */
export function resetMcpControlForTests(): void {
  inFlight = 0;
  const store = getEditorStore();
  store.setMcpControlActive(false);
  store.setMcpControlInterrupted(false);
}

export function getMcpControlInFlight(): number {
  return inFlight;
}

export function beginMcpControl(): void {
  inFlight += 1;
  const store = getEditorStore();
  if (!store.mcpControlActive) {
    store.setMcpControlActive(true);
  }
  // Successful acquire clears a prior interrupt (caller must check busy first).
  if (store.mcpControlInterrupted) {
    store.setMcpControlInterrupted(false);
  }
}

export function endMcpControl(): void {
  inFlight = Math.max(0, inFlight - 1);
  if (inFlight === 0) {
    getEditorStore().setMcpControlActive(false);
  }
}

export function interruptMcpControl(): void {
  const store = getEditorStore();
  if (!store.mcpControlActive && !store.mcpControlInterrupted) return;
  store.setMcpControlInterrupted(true);
}

function userTimelineBusy(store: ReturnType<typeof getEditorStore>): boolean {
  return store.isScrubbing || store.timelineGestureActive;
}

/**
 * Clear interrupt once the user is no longer gesturing so the agent can retry.
 */
export function clearMcpInterruptIfIdle(): void {
  const store = getEditorStore();
  if (!store.mcpControlInterrupted) return;
  if (userTimelineBusy(store)) return;
  store.setMcpControlInterrupted(false);
  if (inFlight === 0) {
    store.setMcpControlActive(false);
  }
}

/**
 * Returns a busy message, or null if MCP may proceed.
 * Scrubbing alone does not block — only export, or user interrupt until idle.
 * Idle = no timeline gesture and no in-flight MCP calls (safe to re-acquire).
 */
export function mcpBusyGuardError(): string | null {
  const store = getEditorStore();
  if (store.exportPhase === "exporting") {
    return MCP_EXPORTING_MESSAGE;
  }
  if (store.mcpControlInterrupted) {
    if (userTimelineBusy(store) || inFlight > 0) {
      return MCP_USER_INTERRUPTED_MESSAGE;
    }
    // Idle after interrupt — allow re-acquire (beginMcpControl clears the flag).
    return null;
  }
  return null;
}
