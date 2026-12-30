import { AuthProvidersManageScope } from "@elysiatools/contracts/auth";
import { ProjectId } from "@elysiatools/contracts/baseSchemas";
import type { ManagedPolicySummary } from "@elysiatools/contracts/managedPolicy";
import { ProviderDriverKind, ProviderInstanceId } from "@elysiatools/contracts/providerInstance";
import { DEFAULT_SERVER_SETTINGS, type ServerSettings } from "@elysiatools/contracts/settings";
import { describe, expect, it } from "vite-plus/test";
import {
  buildProviderInstanceOverridePatch,
  deriveProviderInstanceRows,
  planProviderInstanceUpdate,
  managedInstanceLocks,
  canWriteProviderOverride,
  resolveProviderInstanceEnablement,
  resolveRemoteOperateAccess,
} from "./providerInstanceSettings.ts";

describe("buildProviderInstanceOverridePatch", () => {
  const projectId = ProjectId.make("project-a");
  const instanceId = ProviderInstanceId.make("codex_work");

  it("writes the same choice to every checkout of the project", () => {
    const siblingId = ProjectId.make("project-a-worktree");
    const settings: Pick<ServerSettings, "projectSettingsOverrides"> = {
      projectSettingsOverrides: {
        [siblingId]: { newWorktreesStartFromOrigin: true },
      },
    };

    expect(
      buildProviderInstanceOverridePatch(settings, [projectId, siblingId], instanceId, false),
    ).toEqual({
      [projectId]: { providerInstances: { [instanceId]: { enabled: false } } },
      [siblingId]: {
        newWorktreesStartFromOrigin: true,
        providerInstances: { [instanceId]: { enabled: false } },
      },
    });
  });

  it("sends providerInstances: {} explicitly when clearing the last instance override leaves other keys", () => {
    const settings: Pick<ServerSettings, "projectSettingsOverrides"> = {
      projectSettingsOverrides: {
        [projectId]: {
          newWorktreesStartFromOrigin: true,
          providerInstances: { [instanceId]: { enabled: true } },
        },
      },
    };

    expect(
      buildProviderInstanceOverridePatch(settings, [projectId], instanceId, undefined),
    ).toEqual({
      [projectId]: { newWorktreesStartFromOrigin: true, providerInstances: {} },
    });
  });
});

describe("project scoped enablement", () => {
  const driver = ProviderDriverKind.make("claudeAgent");
  const instanceId = ProviderInstanceId.make("claudeAgent");
  const row = { instanceId, driver, explicitInstance: undefined, isDefault: true };
  const first = ProjectId.make("project-a");
  const second = ProjectId.make("project-a-worktree");
  const settings: Pick<ServerSettings, "providerInstances" | "projectSettingsOverrides"> = {
    providerInstances: {},
    projectSettingsOverrides: {
      [second]: { providerInstances: { [instanceId]: { enabled: false } } },
    },
  };

  it("describes every checkout the switch writes and never falls back to the device", () => {
    expect(resolveProviderInstanceEnablement(settings, row, [first, second], true)).toMatchObject({
      enabled: false,
      mixed: true,
      overridden: true,
      projectScoped: true,
    });
    expect(resolveProviderInstanceEnablement(settings, row, [], true)).toMatchObject({
      projectScoped: true,
      projectDenial: "no-checkout",
    });
    expect(resolveProviderInstanceEnablement(settings, row, [first], false)).toMatchObject({
      projectScoped: true,
      projectDenial: "unsupported",
    });
  });

  it("needs settings:write, and more only when the project's entry carries more", () => {
    const session = { authenticated: true, permissions: ["settings:write" as const] };
    expect(canWriteProviderOverride(session, settings, [first, second], instanceId)).toBe(true);
    const withScripts: typeof settings = {
      ...settings,
      projectSettingsOverrides: { [first]: { defaultProjectScripts: [] } },
    };
    expect(canWriteProviderOverride(session, withScripts, [first], instanceId)).toBe(false);
  });
});

describe("remote operate access", () => {
  it("does not treat the old orchestration grant as provider management", () => {
    expect(
      resolveRemoteOperateAccess({
        session: {
          authenticated: true,
          scopes: ["orchestration:operate"],
          auth: { serverUpdateScope: "environment:maintain" },
        },
        isPending: false,
        hasError: false,
      }),
    ).toBe("denied");
  });

  it("accepts the orchestration grant from a server that predates providers:manage", () => {
    expect(
      resolveRemoteOperateAccess({
        session: { authenticated: true, scopes: ["orchestration:operate"], auth: {} },
        isPending: false,
        hasError: false,
      }),
    ).toBe("granted");
  });
  it("derives access from the environment session's granted scopes", () => {
    expect(
      resolveRemoteOperateAccess({
        session: { authenticated: true, scopes: [AuthProvidersManageScope] },
        isPending: false,
        hasError: false,
      }),
    ).toBe("granted");
    expect(
      resolveRemoteOperateAccess({
        session: { authenticated: true, scopes: ["orchestration:read"] },
        isPending: false,
        hasError: false,
      }),
    ).toBe("denied");
    expect(
      resolveRemoteOperateAccess({
        session: { authenticated: false },
        isPending: false,
        hasError: false,
      }),
    ).toBe("denied");
  });
});

const codex = ProviderDriverKind.make("codex");

const policy: ManagedPolicySummary = {
  organization: "Example Corp",
  lockedSettings: [],
  limits: {
    providers: {
      lockedInstanceFields: {
        [codex]: ["config.binaryPath", "environment.OPENAI_BASE_URL", "environment.HTTPS_PROXY"],
      },
    },
  },
};

describe("managedInstanceLocks", () => {
  it("splits locked instance paths into config keys and environment names", () => {
    const locks = managedInstanceLocks(policy, codex);
    expect(locks && [...locks.configKeys]).toEqual(["binaryPath"]);
    expect(locks && [...locks.environmentNames]).toEqual(["OPENAI_BASE_URL", "HTTPS_PROXY"]);
    expect(locks?.reason).toBe("Managed by Example Corp.");
  });
});

describe("native CLI model defaults", () => {
  it.each([
    [
      "deepseek-v4.1-flash",
      "amazon.ergo-1.0",
      true,
      { instanceId: ProviderInstanceId.make("elysia"), model: "amazon.ergo-1.0" },
    ],
    ["deepseek-v4.1-flash", "deepseek-v4.1-flash", true, undefined],
    ["deepseek-v4.1-flash", "amazon.ergo-1.0", false, undefined],
  ] as const)(
    "aligns a changed native default only with settings permission (%s to %s, write %s)",
    (oldModel, newModel, canWriteSettings, expected) => {
      const instanceId = ProviderInstanceId.make("elysia");
      const result = planProviderInstanceUpdate({
        settings: {
          textGenerationModelSelection: DEFAULT_SERVER_SETTINGS.textGenerationModelSelection,
        },
        providers: [],
        instanceId,
        previous: {
          driver: ProviderDriverKind.make("claudeAgent"),
          config: { elysiaDefaultModel: oldModel },
        },
        next: {
          driver: ProviderDriverKind.make("claudeAgent"),
          config: { elysiaDefaultModel: newModel },
        },
        canWriteSettings,
      });
      expect(result.patch.defaultModelSelection).toEqual(expected);
      expect(result.providerInstanceMutation.instance.config).toEqual({
        elysiaDefaultModel: newModel,
      });
    },
  );
});

describe("provider settings rows", () => {
  it.each([{ enabled: false }, { config: { enabled: false } }])(
    "retains explicitly configured disabled slots: %j",
    (configuration) => {
      const driver = ProviderDriverKind.make("opencode");
      const instanceId = ProviderInstanceId.make("opencode");
      const instance = { driver, ...configuration };
      const settings = { providerInstances: { [instanceId]: instance } };
      const rows = deriveProviderInstanceRows(settings, []);

      expect(rows.find((row) => row.instanceId === instanceId)).toMatchObject({
        driver,
        explicitInstance: instance,
        isDefault: true,
      });
      expect(rows.filter((row) => row.instanceId === instanceId)).toHaveLength(1);
      expect(
        deriveProviderInstanceRows({ providerInstances: {} }, []).map((row) => row.driver),
      ).toEqual(["codex", "claudeAgent"]);
    },
  );
});
