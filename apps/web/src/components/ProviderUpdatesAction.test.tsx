import { act } from "../../test/act";
import { AuthProvidersManageScope } from "@elysiatools/contracts/auth";
import { EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@elysiatools/contracts/providerInstance";
import { type ServerProvider } from "@elysiatools/contracts/server";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { useProviderUpdates } from "./ProviderUpdatesAction";
import { getProviderUpdateRunOutcome } from "./ProviderUpdateLaunchNotification.logic";
import { describeUpdateEverything } from "./sidebar/updateEverything.logic";

const state = vi.hoisted(() => ({
  providers: [] as ServerProvider[],
  update: vi.fn(),
  manageableIds: new Set<EnvironmentId>(),
}));
vi.mock("~/state/session", () => ({
  useEnvironmentsWithScope: (_environments: unknown, scope: string) =>
    scope === AuthProvidersManageScope ? state.manageableIds : new Set<EnvironmentId>(),
}));
vi.mock("~/state/environments", async () => {
  const { reuseProviderUpdateCandidates } =
    await import("./ProviderUpdateLaunchNotification.logic");
  return {
    useEnvironments: () => ({
      environments: [
        {
          environmentId: EnvironmentId.make("local"),
          label: "Work machine",
          connection: { phase: "connected" },
        },
      ],
    }),
    useUncheckedProviders: () => new Map(),
    useProviderUpdateCandidates: () =>
      new Map([
        [EnvironmentId.make("local"), reuseProviderUpdateCandidates(null, state.providers)],
      ]),
  };
});
vi.mock("~/state/use-atom-command", () => ({ useAtomCommand: () => state.update }));
vi.mock("~/state/server", () => ({ serverEnvironment: { updateProvider: {} } }));

const checkedAt = "2026-10-20T00:00:00Z";
function nativeProvider(): ServerProvider {
  const advisory = {
    status: "behind_latest" as const,
    currentVersion: "1.0.0",
    latestVersion: "1.1.0",
    canUpdate: true,
    updateCommand: "native-update",
    checkedAt,
    message: "Update available.",
  };
  return {
    instanceId: ProviderInstanceId.make("elysia"),
    driver: ProviderDriverKind.make("claudeAgent"),
    displayName: "Elysia",
    enabled: true,
    installed: true,
    version: "1.0.0",
    runtimeVersion: "2.0.0",
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt,
    models: [],
    slashCommands: [],
    skills: [],
    versionAdvisory: advisory,
    runtimeVersionAdvisory: {
      ...advisory,
      currentVersion: "2.0.0",
      latestVersion: "2.1.0",
      updateCommand: "runtime-update",
    },
  };
}
function UpdateHarness() {
  const updates = useProviderUpdates();
  const plan = describeUpdateEverything({
    localVersion: null,
    localMachines: [],
    skipped: [],
    servers: [],
    providerMachines: updates.machines.map((machine) => ({
      environmentId: machine.environmentId,
      label: machine.label,
      candidates: machine.candidates,
    })),
  });
  return (
    <>
      <p>
        {plan.summary}
        {plan.rows.map((row) => `${row.label}: ${row.providers.join(", ")}`).join("\n")}
      </p>
      <button onClick={() => updates.updateAll({ quiet: true })}>Update</button>
    </>
  );
}
let renderer: ReactTestRenderer | null = null;
afterEach(async () => {
  await act(() => renderer?.unmount());
  renderer = null;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("confirms distinct CLI updates and dispatches each native update target", async () => {
  const provider = nativeProvider();
  state.providers = [provider];
  const succeeded = {
    status: "succeeded" as const,
    startedAt: checkedAt,
    finishedAt: checkedAt,
    message: "Updated",
    output: null,
  };
  state.update.mockResolvedValue(
    AsyncResult.success({
      providers: [{ ...provider, updateState: succeeded, runtimeUpdateState: succeeded }],
    }),
  );
  await act(async () => {
    renderer = create(<UpdateHarness />);
  });
  expect(renderer!.root.findByType("p").children.join("")).not.toContain("Elysia CLI");
  await act(async () => renderer!.root.findByType("button").props.onClick());
  expect(state.update).not.toHaveBeenCalled();

  state.manageableIds.add(EnvironmentId.make("local"));
  await act(() => renderer!.update(<UpdateHarness />));
  expect(renderer!.root.findByType("p").children.join("")).toBe(
    "Update 2 providersWork machine: Elysia CLI, Claude CLI",
  );
  await act(async () => renderer!.root.findByType("button").props.onClick());
  expect(state.update.mock.calls.map(([request]) => request)).toEqual([
    { environmentId: "local", input: { provider: "claudeAgent", instanceId: "elysia" } },
    {
      environmentId: "local",
      input: { provider: "claudeAgent", instanceId: "elysia", updateTarget: "runtime" },
    },
  ]);

  state.manageableIds.clear();
  await act(() => renderer!.update(<UpdateHarness />));
  expect(renderer!.root.findByType("p").children.join("")).not.toContain("Elysia CLI");
  state.update.mockClear();
  await act(async () => renderer!.root.findByType("button").props.onClick());
  expect(state.update).not.toHaveBeenCalled();
});

it("reads the runtime result separately from a successful native CLI update", () => {
  const provider = nativeProvider();
  expect(
    getProviderUpdateRunOutcome({
      environmentId: EnvironmentId.make("local"),
      machineLabel: "Work machine",
      driver: ProviderDriverKind.make("claudeAgent"),
      instanceId: provider.instanceId,
      updateTarget: "runtime",
      result: AsyncResult.success({
        providers: [
          {
            ...provider,
            updateState: {
              status: "succeeded",
              startedAt: checkedAt,
              finishedAt: checkedAt,
              message: "Native updated",
              output: null,
            },
            runtimeUpdateState: {
              status: "failed",
              startedAt: checkedAt,
              finishedAt: checkedAt,
              message: "Runtime failed",
              output: null,
            },
          },
        ],
      }),
    }),
  ).toEqual({ status: "failed", line: "Work machine · Claude CLI: Runtime failed" });
});
