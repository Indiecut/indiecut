import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { createEmptyProject } from "../../project/createProject";
import { getEditorStore } from "../../store/editorStore";
import {
  beginMcpControl,
  clearMcpInterruptIfIdle,
  endMcpControl,
  getMcpControlInFlight,
  interruptMcpControl,
  mcpBusyGuardError,
  MCP_EXPORTING_MESSAGE,
  MCP_USER_INTERRUPTED_MESSAGE,
  resetMcpControlForTests,
} from "./mcpControl";

describe("mcpControl", () => {
  beforeEach(() => {
    getEditorStore().setProject(createEmptyProject());
    getEditorStore().setExportPhase("settings");
    getEditorStore().setScrubbing(false);
    getEditorStore().setTimelineGestureActive(false);
    resetMcpControlForTests();
  });

  it("scrubbing alone does not busy-block MCP", () => {
    getEditorStore().setScrubbing(true);
    assert.equal(mcpBusyGuardError(), null);
  });

  it("exporting blocks MCP", () => {
    getEditorStore().setExportPhase("exporting");
    assert.equal(mcpBusyGuardError(), MCP_EXPORTING_MESSAGE);
  });

  it("refcount toggles mcpControlActive", () => {
    beginMcpControl();
    assert.equal(getMcpControlInFlight(), 1);
    assert.equal(getEditorStore().mcpControlActive, true);
    beginMcpControl();
    assert.equal(getMcpControlInFlight(), 2);
    endMcpControl();
    assert.equal(getEditorStore().mcpControlActive, true);
    endMcpControl();
    assert.equal(getMcpControlInFlight(), 0);
    assert.equal(getEditorStore().mcpControlActive, false);
  });

  it("interrupt while gesturing blocks until idle", () => {
    beginMcpControl();
    getEditorStore().setTimelineGestureActive(true);
    interruptMcpControl();
    assert.equal(mcpBusyGuardError(), MCP_USER_INTERRUPTED_MESSAGE);

    endMcpControl();
    assert.equal(mcpBusyGuardError(), MCP_USER_INTERRUPTED_MESSAGE);

    getEditorStore().setTimelineGestureActive(false);
    clearMcpInterruptIfIdle();
    assert.equal(getEditorStore().mcpControlInterrupted, false);
    assert.equal(mcpBusyGuardError(), null);
  });

  it("interrupt mid-flight blocks new acquires until idle", () => {
    beginMcpControl();
    interruptMcpControl();
    assert.equal(mcpBusyGuardError(), MCP_USER_INTERRUPTED_MESSAGE);
    endMcpControl();
    // Idle + no in-flight → allow re-acquire
    assert.equal(mcpBusyGuardError(), null);
    beginMcpControl();
    assert.equal(getEditorStore().mcpControlInterrupted, false);
    endMcpControl();
  });
});
