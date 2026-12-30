import { EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import type { ProjectReadFileResult } from "@elysiatools/contracts/project";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { describe, expect, it, vi } from "vite-plus/test";

const projectFile = vi.hoisted(async () => {
  const { AsyncResult, Atom } = await import("effect/reactivity");
  return {
    query: Atom.make<AsyncResult.AsyncResult<ProjectReadFileResult, never>>(AsyncResult.initial()),
  };
});

vi.mock("~/state/projects", async () => {
  const { Atom } = await import("effect/reactivity");
  const { query } = await projectFile;
  const optimistic = Atom.make<{ data: ProjectReadFileResult } | null>(null);
  return {
    projectEnvironment: {
      readFile: () => query,
      optimisticFile: () => optimistic,
    },
  };
});

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { peekElysiaProjectFile, readElysiaProjectFile } from "./elysiaProjectFileDefaults";

const environmentId = EnvironmentId.make("environment-1");

function t3Json(contents: string): ProjectReadFileResult {
  return { relativePath: "t3.json", contents, byteLength: contents.length, truncated: false };
}

describe("peekElysiaProjectFile", () => {
  it.each([
    [
      "after a read",
      AsyncResult.success(t3Json('{"defaultThreadEnvMode":"local"}')),
      { defaultThreadEnvMode: "local" },
    ],
    [
      "while a refresh is in flight",
      AsyncResult.waiting(AsyncResult.success(t3Json('{"defaultThreadEnvMode":"local"}'))),
      undefined,
    ],
  ])("returns the cached file %s", async (_, result, expected) => {
    appAtomRegistry.set((await projectFile).query, result);
    expect(peekElysiaProjectFile(environmentId, "/repo")).toEqual(expected);
  });
});

describe("readElysiaProjectFile", () => {
  const cached = t3Json('{"defaultThreadEnvMode":"worktree"}');

  it.each([
    [
      "retries a settled read failure instead of keeping stale defaults",
      AsyncResult.success(t3Json('{"defaultThreadEnvMode":"local"}')),
      { defaultThreadEnvMode: "local" },
      AsyncResult.failure<ProjectReadFileResult, never>(Cause.die("disconnected"), {
        previousSuccess: Option.some(AsyncResult.success(cached)),
      }),
    ],
    [
      "takes a refresh that finds no file",
      AsyncResult.success({ ...cached, contents: "", exists: false }),
      null,
      undefined,
    ],
    [
      "keeps the last file when a refresh fails",
      AsyncResult.failure<ProjectReadFileResult, never>(Cause.die("read failed"), {
        previousSuccess: Option.some(AsyncResult.success(cached)),
      }),
      { defaultThreadEnvMode: "worktree" },
      undefined,
    ],
  ])("%s", async (_, settled, expected, initial) => {
    const { query } = await projectFile;
    appAtomRegistry.set(query, initial ?? AsyncResult.waiting(AsyncResult.success(cached)));
    const read = readElysiaProjectFile(environmentId, "/repo");
    appAtomRegistry.set(query, settled);
    await expect(read).resolves.toEqual(expected);
  });
});
