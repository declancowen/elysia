import type { OptimisticProjectFile } from "@elysiatools/client-runtime/state/projects";
import { AuthFilesystemReadScope, type AuthSessionState } from "@elysiatools/contracts/auth";
import { EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import {
  ProjectReadFileError,
  type ProjectReadFileResult,
  type ProjectListEntriesResult,
} from "@elysiatools/contracts/project";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { useWorkspaceMutationRefresh } from "~/hooks/useWorkspaceMutationRefresh";
import { useElysiaProjectFileState } from "~/hooks/useElysiaProjectFileScripts";
import { useProjectEntriesQuery, useProjectFileQuery } from "./projectFilesQueryState";
function deferred<A>() {
  let resolve!: (value: A) => void;
  const promise = new Promise<A>((complete) => {
    resolve = complete;
  });
  return {
    promise,
    resolve,
  };
}

const authorizationMocks = vi.hoisted(() => ({
  sessionAtom: null as Atom.Atom<
    AsyncResult.AsyncResult<Pick<AuthSessionState, "authenticated" | "scopes">, Error>
  > | null,
  phase: "connected" as "connected" | "offline",
}));

vi.mock("gt-react", async (importOriginal) => {
  const gt = await importOriginal<typeof import("gt-react")>();
  return { ...gt, useMessages: () => gt.mSource };
});
vi.mock("~/state/session", () => ({
  environmentSession: { sessionStateAtom: () => authorizationMocks.sessionAtom },
}));

vi.mock("~/state/presentation", () => ({
  useEnvironmentConnection: () => ({
    isReady: true,
    connection: { phase: authorizationMocks.phase, error: null },
  }),
}));

const projectMocks = vi.hoisted(() => ({
  listEntries: vi.fn(),
  optimisticFile: vi.fn(),
  readFile: vi.fn(),
}));

const atomHooks = vi.hoisted(() => ({
  registry: null as {
    get(atom: object): unknown;
    refresh(atom: object): void;
  } | null,
}));

const reactHooks = vi.hoisted(() => {
  let cursor = 0;
  let refs: Array<{ current: unknown }> = [];
  const nextIndex = () => cursor++;

  return {
    beginRender() {
      cursor = 0;
    },
    reset() {
      cursor = 0;
      refs = [];
    },
    useCallback<A>(callback: A): A {
      nextIndex();
      return callback;
    },
    useEffect(effect: () => void): void {
      nextIndex();
      effect();
    },
    useRef<A>(initialValue: A): { current: A } {
      const index = nextIndex();
      refs[index] ??= { current: initialValue };
      return refs[index] as { current: A };
    },
  };
});

vi.mock("@effect/atom-react", () => ({
  useAtomRefresh: (atom: object) => () => {
    atomHooks.registry?.refresh(atom);
  },
  useAtomValue: (atom: object) => atomHooks.registry?.get(atom),
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useCallback: reactHooks.useCallback,
    useEffect: reactHooks.useEffect,
    useMemo: <A,>(factory: () => A) => factory(),
    useRef: reactHooks.useRef,
  };
});

vi.mock("~/state/projects", () => ({
  projectEnvironment: projectMocks,
}));

vi.mock("~/state/queries", () => ({
  useProjectPathSearch: vi.fn(),
}));

const environmentId = EnvironmentId.make("environment-1");
const decodeReadError = Schema.decodeSync(ProjectReadFileError);

function file(contents: string): ProjectReadFileResult {
  return {
    relativePath: "src/preview.ts",
    contents,
    byteLength: contents.length,
    truncated: false,
  };
}

function projectEntries(paths: readonly string[]): ProjectListEntriesResult {
  return {
    entries: paths.map((path) => ({ path, kind: "file" })),
    truncated: false,
  };
}

async function flushEffects(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("project query refresh", () => {
  beforeEach(() => {
    authorizationMocks.sessionAtom = Atom.make(
      AsyncResult.success({ authenticated: true, scopes: [AuthFilesystemReadScope] }),
    );
    authorizationMocks.phase = "connected";
    projectMocks.listEntries.mockReset();
    projectMocks.optimisticFile.mockReset();
    projectMocks.readFile.mockReset();
    reactHooks.reset();
  });

  it("does not query or expose optimistic file contents without read permission", () => {
    authorizationMocks.sessionAtom = Atom.make(
      AsyncResult.success({ authenticated: true, scopes: [] }),
    );
    const registry = AtomRegistry.make();
    atomHooks.registry = registry;
    projectMocks.optimisticFile.mockReturnValue(Atom.make({ data: file("cached contents") }));
    try {
      const query = useProjectFileQuery(environmentId, "/repo", "src/preview.ts");
      expect(projectMocks.readFile).not.toHaveBeenCalled();
      expect(query.data).toBeNull();
      expect(query.error).toBe("This connection cannot read host files.");
      expect(query.isPending).toBe(false);
      const entries = useProjectEntriesQuery(environmentId, "/repo");
      expect(projectMocks.listEntries).not.toHaveBeenCalled();
      expect(entries.data).toBeNull();
      expect(entries.error).toBe("This connection cannot read host files.");
      expect(entries.isPending).toBe(false);
    } finally {
      registry.dispose();
      atomHooks.registry = null;
    }
  });

  it("drops cached contents once a refreshed read finds the file gone", () => {
    const read = Atom.make<AsyncResult.AsyncResult<ProjectReadFileResult, ProjectReadFileError>>(
      AsyncResult.success(file("cached contents")),
    ).pipe(Atom.keepAlive);
    const optimistic = Atom.make<OptimisticProjectFile | null>(null).pipe(Atom.keepAlive);
    projectMocks.readFile.mockReturnValue(read);
    projectMocks.optimisticFile.mockReturnValue(optimistic);
    const registry = AtomRegistry.make();
    atomHooks.registry = registry;
    try {
      expect(useProjectFileQuery(environmentId, "/repo", "src/preview.ts").data).not.toBeNull();

      // An agent renamed the file; the next read after its turn fails to resolve the path.
      const previous = registry.get(read);
      registry.set(
        read,
        AsyncResult.fail(
          new ProjectReadFileError({
            cwd: "/repo",
            relativePath: "src/preview.ts",
            failure: "operation_failed",
            operation: "realpath-target",
            operationPath: "/repo/src/preview.ts",
          }),
          { previousSuccess: AsyncResult.isSuccess(previous) ? Option.some(previous) : undefined },
        ),
      );

      const query = useProjectFileQuery(environmentId, "/repo", "src/preview.ts");
      expect(query.error).not.toBeNull();
      // Keeping the old contents leaves the editor live, and its autosave recreates the file.
      expect(query.data).toBeNull();
      expect(query.isFile).toBe(false);

      // A confirmed saved overlay kept for a closed preview must not mask the same error.
      registry.set(optimistic, {
        saved: true,
        confirmingQuery: read,
        data: file("saved contents"),
      });
      const savedQuery = useProjectFileQuery(environmentId, "/repo", "src/preview.ts");
      expect(savedQuery.error).not.toBeNull();
      expect(savedQuery.data).toBeNull();
      expect(savedQuery.isFile).toBe(false);

      // An unsaved draft stays visible so the user does not lose edits.
      registry.set(optimistic, {
        saved: false,
        data: file("unsaved draft"),
        replaces: [],
        changedOnDisk: false,
      });
      expect(useProjectFileQuery(environmentId, "/repo", "src/preview.ts").data?.contents).toBe(
        "unsaved draft",
      );

      // An open attachment can have the name of a file whose draft waits for a decision.
      registry.set(optimistic, {
        saved: false,
        data: file("unsaved draft"),
        replaces: [],
        changedOnDisk: true,
      });
      expect(useProjectFileQuery(environmentId, "/repo", "src/preview.ts", false)).toMatchObject({
        data: null,
        changedOnDisk: false,
      });
    } finally {
      registry.dispose();
      atomHooks.registry = null;
    }
  });

  it("refetches a listing when the workspace mutation changes, not when it is first read", async () => {
    let fetches = 0;
    const listing = Atom.make(() => {
      fetches += 1;
      return AsyncResult.success({ entries: [], truncated: false });
    }).pipe(Atom.keepAlive);
    projectMocks.listEntries.mockReturnValue(listing);
    const registry = AtomRegistry.make();
    atomHooks.registry = registry;
    const read = (mutationId: string | null) =>
      useProjectEntriesQuery(environmentId, "/repo", "src", mutationId);

    try {
      read("mutation-1");
      read("mutation-1");
      expect(fetches).toBe(1);

      read("mutation-2");
      // The refetch runs after the render that read the new revision; a reader that is not
      // subscribed sees it on its next read.
      await Promise.resolve();
      read("mutation-2");
      expect(fetches).toBe(2);
    } finally {
      registry.dispose();
      atomHooks.registry = null;
    }
  });

  it("keeps elysia.json and the file tree loading until the file grant arrives", () => {
    authorizationMocks.sessionAtom = Atom.make(AsyncResult.initial());
    const registry = AtomRegistry.make();
    atomHooks.registry = registry;
    const config = {
      defaultThreadEnvMode: "worktree",
      scripts: [{ name: "Test", command: "vp test" }],
    };
    projectMocks.readFile.mockReturnValue(
      Atom.make(AsyncResult.success(file(JSON.stringify(config)))),
    );
    projectMocks.listEntries.mockReturnValue(
      Atom.make(AsyncResult.success(projectEntries(["elysia.json"]))),
    );
    projectMocks.optimisticFile.mockReturnValue(Atom.make(null));
    try {
      expect(useProjectFileQuery(environmentId, "/repo", "elysia.json")).toMatchObject({
        data: null,
        error: null,
        isPending: true,
      });
      expect(useProjectEntriesQuery(environmentId, "/repo")).toMatchObject({
        data: null,
        error: null,
        isPending: true,
      });
      expect(useElysiaProjectFileState(environmentId, "/repo").status).toBe("loading");
      expect(projectMocks.readFile).not.toHaveBeenCalled();
      expect(projectMocks.listEntries).not.toHaveBeenCalled();

      authorizationMocks.sessionAtom = Atom.make(
        AsyncResult.success({ authenticated: true, scopes: [AuthFilesystemReadScope] }),
      );
      expect(useElysiaProjectFileState(environmentId, "/repo")).toEqual({
        status: "valid",
        refresh: expect.any(Function),
        file: config,
        scripts: config.scripts,
      });
      expect(useProjectEntriesQuery(environmentId, "/repo")).toMatchObject({
        data: projectEntries(["elysia.json"]),
        error: null,
        isPending: false,
      });
    } finally {
      registry.dispose();
      atomHooks.registry = null;
    }
  });

  it.each(["connected", "offline"] as const)(
    "preserves cached elysia.json defaults and scripts during a granted refresh while %s",
    (phase) => {
      authorizationMocks.phase = phase;
      authorizationMocks.sessionAtom = Atom.make(
        AsyncResult.success(
          { authenticated: true, scopes: [AuthFilesystemReadScope] },
          { waiting: true },
        ),
      );
      const registry = AtomRegistry.make();
      atomHooks.registry = registry;
      const config = {
        defaultThreadEnvMode: "worktree",
        scripts: [{ name: "Test", command: "vp test" }],
      };
      projectMocks.readFile.mockReturnValue(
        Atom.make(AsyncResult.success(file(JSON.stringify(config)), { waiting: true })),
      );
      projectMocks.optimisticFile.mockReturnValue(Atom.make(null));
      try {
        expect(useProjectFileQuery(environmentId, "/repo", "elysia.json")).toMatchObject({
          error: null,
          isPending: true,
        });
        expect(useElysiaProjectFileState(environmentId, "/repo")).toEqual({
          status: "valid",
          refresh: expect.any(Function),
          file: config,
          scripts: config.scripts,
        });
      } finally {
        registry.dispose();
        atomHooks.registry = null;
      }
    },
  );

  it.each([
    { phase: "connected", sessionError: "The session request timed out." },
    { phase: "offline", sessionError: null },
  ] as const)(
    "reports unavailable file access for $phase connections",
    ({ phase, sessionError }) => {
      authorizationMocks.phase = phase;
      authorizationMocks.sessionAtom = Atom.make(
        sessionError === null
          ? AsyncResult.initial<Pick<AuthSessionState, "authenticated" | "scopes">, Error>()
          : AsyncResult.failure<Pick<AuthSessionState, "authenticated" | "scopes">, Error>(
              Cause.fail(new Error(sessionError)),
            ),
      );
      const registry = AtomRegistry.make();
      atomHooks.registry = registry;
      projectMocks.optimisticFile.mockReturnValue(Atom.make({ data: file("cached contents") }));
      try {
        const unavailable = {
          data: null,
          error: sessionError ?? "This environment is not connected.",
          isPending: false,
        };
        expect(useProjectFileQuery(environmentId, "/repo", "src/preview.ts")).toMatchObject(
          unavailable,
        );
        expect(useProjectEntriesQuery(environmentId, "/repo")).toMatchObject(unavailable);
        expect(projectMocks.readFile).not.toHaveBeenCalled();
        expect(projectMocks.listEntries).not.toHaveBeenCalled();
      } finally {
        registry.dispose();
        atomHooks.registry = null;
      }
    },
  );

  it("leaves disabled file queries idle while the file grant loads", () => {
    authorizationMocks.sessionAtom = Atom.make(AsyncResult.initial());
    const registry = AtomRegistry.make();
    atomHooks.registry = registry;
    projectMocks.optimisticFile.mockReturnValue(Atom.make(null));
    try {
      expect(useProjectFileQuery(environmentId, "/repo", "elysia.json", false)).toMatchObject({
        data: null,
        error: null,
        isPending: false,
      });
      expect(useElysiaProjectFileState(environmentId, null).status).toBe("missing");
      expect(projectMocks.readFile).not.toHaveBeenCalled();
    } finally {
      registry.dispose();
      atomHooks.registry = null;
    }
  });

  it("revalidates cached entries when a workspace mutation is observed after mounting", async () => {
    const requests: Array<ReturnType<typeof deferred<ProjectListEntriesResult>>> = [];
    const entriesAtom = Atom.make(
      Effect.promise(() => {
        const request = deferred<ProjectListEntriesResult>();
        requests.push(request);
        return request.promise;
      }),
    ).pipe(Atom.swr({ staleTime: 30_000, revalidateOnMount: true }));
    const registry = AtomRegistry.make();
    const unmount = registry.mount(entriesAtom);
    projectMocks.listEntries.mockReturnValue(entriesAtom);
    atomHooks.registry = registry;
    let renderedPaths: readonly string[] = [];

    const render = (mutationId: string | null) => {
      reactHooks.beginRender();
      const query = useProjectEntriesQuery(environmentId, "/repo");
      renderedPaths = query.data?.entries.map((entry) => entry.path) ?? [];
      useWorkspaceMutationRefresh({
        mutationId,
        refresh: query.refresh,
        resourceKey: "files:environment-1:/repo",
      });
    };

    try {
      await flushEffects();
      expect(requests).toHaveLength(1);
      requests[0]!.resolve(projectEntries(["src/old.ts"]));
      await flushEffects();

      render(null);
      expect(renderedPaths).toEqual(["src/old.ts"]);
      render("mutation-1");
      await flushEffects();
      expect(requests).toHaveLength(2);

      requests[1]!.resolve(projectEntries(["src/new.ts"]));
      await flushEffects();
      render("mutation-1");
      expect(renderedPaths).toEqual(["src/new.ts"]);
      expect(requests).toHaveLength(2);
    } finally {
      unmount();
      registry.dispose();
      atomHooks.registry = null;
    }
  });

  it("does not issue a file read for a disabled image preview", async () => {
    const requests: Array<ReturnType<typeof deferred<ProjectReadFileResult>>> = [];
    const readAtom = Atom.make(
      Effect.promise(() => {
        const request = deferred<ProjectReadFileResult>();
        requests.push(request);
        return request.promise;
      }),
    );
    const registry = AtomRegistry.make();
    projectMocks.readFile.mockReturnValue(readAtom);
    projectMocks.optimisticFile.mockReturnValue(Atom.make(null));
    atomHooks.registry = registry;

    try {
      reactHooks.beginRender();
      const query = useProjectFileQuery(environmentId, "/repo", "preview.png", false);
      useWorkspaceMutationRefresh({
        enabled: false,
        mutationId: "mutation-1",
        refresh: query.refresh,
        resourceKey: "file:environment-1:/repo:preview.png",
      });
      await flushEffects();

      expect(projectMocks.readFile).not.toHaveBeenCalled();
      expect(query.readError).toBeNull();
      expect(requests).toHaveLength(0);
    } finally {
      registry.dispose();
      atomHooks.registry = null;
    }
  });

  it("reports a directory named like an image as not a file", async () => {
    const readAtom = Atom.make(
      Effect.fail(
        new ProjectReadFileError({
          cwd: "/repo",
          relativePath: "assets.png",
          failure: "path_not_file",
        }),
      ),
    );
    const registry = AtomRegistry.make();
    const unmount = registry.mount(readAtom);
    projectMocks.readFile.mockReturnValue(readAtom);
    projectMocks.optimisticFile.mockReturnValue(Atom.make(null));
    atomHooks.registry = registry;

    try {
      await flushEffects();
      reactHooks.beginRender();
      const query = useProjectFileQuery(environmentId, "/repo", "assets.png");
      expect(query.isNotFile).toBe(true);
      expect(query.readError?.failure).toBe("path_not_file");
      expect(query.data).toBeNull();
    } finally {
      unmount();
      registry.dispose();
      atomHooks.registry = null;
    }
  });

  it("reports a directory read as not a file", async () => {
    const readAtom = Atom.make(
      Effect.fail(
        new ProjectReadFileError({
          cwd: "/repo",
          relativePath: ".agents/skills",
          failure: "path_not_file",
        }),
      ),
    );
    const registry = AtomRegistry.make();
    const unmount = registry.mount(readAtom);
    projectMocks.readFile.mockReturnValue(readAtom);
    projectMocks.optimisticFile.mockReturnValue(Atom.make(null));
    atomHooks.registry = registry;

    try {
      await flushEffects();
      reactHooks.beginRender();
      const query = useProjectFileQuery(environmentId, "/repo", ".agents/skills");
      expect(query.isNotFile).toBe(true);
      expect(query.readError?.failure).toBe("path_not_file");
      expect(query.data).toBeNull();
    } finally {
      unmount();
      registry.dispose();
      atomHooks.registry = null;
    }
  });

  it("retains decoded read failure context for the connected environment", async () => {
    const error = decodeReadError({
      _tag: "ProjectReadFileError",
      cwd: "C:\\workspace",
      relativePath: "workspace/outline.md",
      failure: "operation_failed",
      operation: "realpath-target",
      operationPath: "C:\\workspace\\workspace\\outline.md",
      resolvedPath: "C:\\workspace\\workspace\\outline.md",
      message: "Failed to read workspace file.",
    });
    const readAtom = Atom.make(Effect.fail(error));
    const registry = AtomRegistry.make();
    const unmount = registry.mount(readAtom);
    projectMocks.readFile.mockReturnValue(readAtom);
    projectMocks.optimisticFile.mockReturnValue(Atom.make(null));
    atomHooks.registry = registry;

    try {
      await flushEffects();
      reactHooks.beginRender();
      const query = useProjectFileQuery(environmentId, "C:\\workspace", "workspace/outline.md");
      expect(query.readError).toBe(error);
      expect(query.error).toBe(error.message);
      expect(query.isNotFile).toBe(false);
      expect(query.data).toBeNull();
    } finally {
      unmount();
      registry.dispose();
      atomHooks.registry = null;
    }
  });
});
