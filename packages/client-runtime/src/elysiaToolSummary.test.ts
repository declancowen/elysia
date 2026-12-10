import { describe, expect, it } from "vite-plus/test";

import { summarizeElysiaToolCalls, type ElysiaToolSummaryCall } from "./elysiaToolSummary.ts";

function completed(input: unknown, output?: unknown): ElysiaToolSummaryCall {
  return { input, output, outcome: "completed" };
}

describe("summarizeElysiaToolCalls", () => {
  it("reads provider result envelopes without treating JSON in the message as result data", () => {
    const result = { messageId: "message-1", threadId: "actual-thread" };
    const json = JSON.stringify(result);
    const outputs = [
      result,
      { structuredContent: result },
      [{ type: "text", text: json }],
      { content: [{ text: { text: json } }], isError: false },
      json,
    ];
    const calls = outputs.map((output) =>
      completed(
        {
          toolName: "elysia_thread_send",
          args: { threadId: "input-thread", message: '{"threadId":"fake"}' },
        },
        output,
      ),
    );
    expect(summarizeElysiaToolCalls("thread-send", calls).label).toBe("Sent 1 message to 1 thread");
    expect(
      summarizeElysiaToolCalls("thread-send", [
        completed({ toolName: "elysia_thread_send", args: { threadId: "input-thread" } }),
        completed({ threadId: "input-thread" }),
      ]).label,
    ).toBe("Sent 2 messages to 1 thread");
    const secret = "fixture-mcp-secret-do-not-display";
    for (const action of ["mcp-servers-read", "mcp-server-update"] as const) {
      const summary = summarizeElysiaToolCalls(action, [
        completed(
          { name: "linear", server: { env: { TOKEN: secret } } },
          { servers: { linear: { env: { TOKEN: secret } } } },
        ),
      ]);
      expect(summary.label).toContain("MCP server");
      expect(summary.label).not.toContain(secret);
      expect(summary.label).not.toContain("environment preferences");
    }
    expect(
      summarizeElysiaToolCalls("page-read", [completed({ id: "a" }), completed({ id: "b" })]).label,
    ).toBe("Read 2 pages");
  });

  it("excludes failed and unfinished sends even if the provider reports completed", () => {
    const calls: ElysiaToolSummaryCall[] = [
      completed({ threadId: "success" }, { messageId: "ok", threadId: "success" }),
      completed(
        { threadId: "failed" },
        { isError: true, structuredContent: { threadId: "failed" } },
      ),
      completed({ threadId: "failed" }, [
        { type: "text", text: JSON.stringify({ _tag: "OrchestratorMcpFailure" }) },
      ]),
      { input: { threadId: "cancelled" }, output: undefined, outcome: "unfinished" },
    ];
    expect(summarizeElysiaToolCalls("thread-send", calls)).toEqual({
      label: "Sent 1 message to 1 thread",
      failedCount: 2,
    });
    expect(summarizeElysiaToolCalls("thread-send", [calls[1]!])).toEqual({
      label: "Tried to send 1 message to 1 thread",
      failedCount: 1,
    });
  });

  it("does not confuse a child's failure or wait timeout with failure of the orchestration call", () => {
    const failedChild = { taskId: "task-1", status: "failed", summary: "command not found" };
    expect(
      summarizeElysiaToolCalls("delegate", [
        completed({}, failedChild),
        completed({}, failedChild),
      ]),
    ).toEqual({
      label: "Delegated 1 task",
      failedCount: 0,
    });
    expect(
      summarizeElysiaToolCalls(
        "task-status",
        Array.from({ length: 4 }, () => completed({ taskId: "task-1" }, failedChild)),
      ).label,
    ).toBe("Checked task status 4 times");
    expect(
      summarizeElysiaToolCalls("thread-wait", [
        completed({ threadId: "thread-1" }, { threadId: "thread-1", timedOut: true }),
      ]),
    ).toEqual({
      label: "Waited on 1 thread",
      failedCount: 0,
    });
  });
});
