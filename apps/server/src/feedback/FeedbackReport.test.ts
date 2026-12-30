import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import type * as Command from "effect/cli/Command";
import { makeCli } from "../binCli.ts";
import { resolveFeedbackSubject } from "./FeedbackReport.ts";
const listedPaths = (command: Command.Command.Any, prefix: string): ReadonlyArray<string> => {
  const path = prefix === "" ? command.name : `${prefix} ${command.name}`;
  return [
    path,
    ...command.subcommands.flatMap((group) =>
      group.commands
        .filter((child) => !child.unlisted)
        .flatMap((child) => listedPaths(child, path)),
    ),
  ];
};
describe("resolveFeedbackSubject", () => {
  it.effect("keeps every listed Elysia command as the subject", () =>
    Effect.gen(function* () {
      const paths = listedPaths(yield* makeCli({ cloudEnabled: true }), "");
      expect(paths).toContain("elysia thread send");
      expect(paths.filter((path) => resolveFeedbackSubject(path, []) !== path)).toEqual([]);
      for (const subject of ["", "acme payments roadmap", "mcp__other__elysia_thread_read"]) {
        expect(resolveFeedbackSubject(subject, ["elysia_thread_read"])).toBe("general");
      }
    }),
  );
  it("resolves an unlisted Elysia tool under single- or double-underscore prefixes", () => {
    const tools = ["elysia_feedback", "tool_search", "tool_call"];
    for (const [name, subject] of [
      ["mcp_elysia_tool_search", "tool_search"],
      ["elysia_elysia_feedback", "elysia_feedback"],
      ["elysia-direct.tool_call", "tool_call"],
      ["mcp_elysia_not_a_tool", "general"],
      ["elysia-thread_1_not_a_tool", "general"],
    ] as const) {
      expect(resolveFeedbackSubject(name, tools), name).toBe(subject);
    }
  });
});
