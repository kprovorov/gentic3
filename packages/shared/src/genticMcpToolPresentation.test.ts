import { describe, expect, it } from "vite-plus/test";

import {
  GENTIC_MCP_TOOL_NAMES,
  resolveGenticMcpSummaryAction,
  resolveGenticMcpToolPresentation,
} from "./genticMcpToolPresentation.ts";

describe("resolveGenticMcpToolPresentation", () => {
  it("recognizes every Gentic tool across provider prefixes and completion suffixes", () => {
    for (const tool of GENTIC_MCP_TOOL_NAMES) {
      const presentation = resolveGenticMcpToolPresentation(tool);
      for (const prefix of [
        "mcp__gentic-app__",
        "mcp__gentic_app__",
        "mcp__gentic__",
        "Gentic-app.",
        "gentic.",
        "gentic-app-direct.",
        "mcp__gentic_app_direct__",
        "gentic_app/",
        "gentic:",
        "mcp_gentic-app_",
        "Gentic ",
        "gentic · ",
      ]) {
        expect(resolveGenticMcpToolPresentation(`${prefix}${tool} completed`), tool).toEqual(
          presentation,
        );
      }
      expect(resolveGenticMcpToolPresentation(`mcp__another-server__${tool}`), tool).toBeNull();
    }
  });
});

describe("resolveGenticMcpSummaryAction", () => {
  it("summarizes an action tool by the action each call ran", () => {
    expect(resolveGenticMcpSummaryAction("mcp__gentic-app__gentic_queue", { action: "list" })).toBe(
      "queue-list",
    );
    expect(resolveGenticMcpSummaryAction("gentic_queue", { action: "edit" })).toBe("queue-edit");
    expect(resolveGenticMcpSummaryAction("gentic_thread_transfer", { action: "status" })).toBe(
      "thread-transfers",
    );
    expect(resolveGenticMcpSummaryAction("gentic_thread_configure", {})).toBe(
      "thread-configuration",
    );
    expect(
      resolveGenticMcpSummaryAction("gentic_thread_configure", {
        toolName: "gentic_thread_configure",
        args: { modelSelection: { provider: "codex", model: "gpt-5" } },
      }),
    ).toBe("thread-configure");
    expect(resolveGenticMcpSummaryAction("schedule_task", { scheduledTaskId: "task-1" })).toBe(
      "schedule-update",
    );
    expect(resolveGenticMcpSummaryAction("delegate_task", { task: "x" })).toBe("delegate");
  });
});
