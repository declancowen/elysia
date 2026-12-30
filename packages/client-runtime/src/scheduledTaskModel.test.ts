import { describe, expect, it } from "@effect/vitest";
import { ProjectId } from "@elysiatools/contracts/baseSchemas";
import { ANTIGRAVITY_DEFAULT_MODEL } from "@elysiatools/contracts/model";
import { ProviderInstanceId } from "@elysiatools/contracts/providerInstance";
import type { ServerConfig } from "@elysiatools/contracts/server";
import { DEFAULT_SERVER_SETTINGS } from "@elysiatools/contracts/settings";

import { scheduledTaskDefaultModel } from "./scheduledTaskModel.ts";

const codex = ProviderInstanceId.make("claudeAgent");
const claude = ProviderInstanceId.make("elysia-secondary");
const projectId = ProjectId.make("project");

const TEST_SETTINGS = {
  ...DEFAULT_SERVER_SETTINGS,
  providerInstances: {
    ...DEFAULT_SERVER_SETTINGS.providerInstances,
    [claude]: { driver: "claudeAgent", enabled: true },
  },
};

const provider = (instanceId: ProviderInstanceId, models: ReadonlyArray<object>, extra = {}) => ({
  instanceId,
  driver: "claudeAgent",
  enabled: true,
  installed: true,
  status: "ready",
  auth: { status: "authenticated" },
  models: models.map((model) => ({ isCustom: false, capabilities: null, ...model })),
  ...extra,
});

describe("scheduledTaskDefaultModel", () => {
  const projectSelection = { instanceId: codex, model: "project-model" };
  const config = {
    settings: {
      ...TEST_SETTINGS,
      defaultModelSelection: { instanceId: codex, model: "environment-model" },
    },
    providers: [
      provider(codex, [
        { slug: "environment-model", name: "Environment" },
        { slug: "project-model", name: "Project" },
      ]),
    ],
  } as unknown as ServerConfig;

  it("prefers the project's configured model", () => {
    expect(
      scheduledTaskDefaultModel(config, { id: projectId, defaultModelSelection: projectSelection }),
    ).toEqual(projectSelection);
    const overridden = {
      ...config,
      settings: {
        ...config.settings,
        projectSettingsOverrides: { [projectId]: { defaultModelSelection: projectSelection } },
      },
    };
    expect(scheduledTaskDefaultModel(overridden, { id: projectId })).toEqual(projectSelection);
  });

  it("keeps a dormant provider's saved default unavailable", () => {
    const antigravity = ProviderInstanceId.make("antigravity");
    const saved = { instanceId: antigravity, model: ANTIGRAVITY_DEFAULT_MODEL };
    const withAlias = {
      settings: {
        ...TEST_SETTINGS,
        defaultModelSelection: saved,
        providerInstances: { [antigravity]: { driver: "antigravity", enabled: true } },
      },
      providers: [
        {
          ...provider(antigravity, [
            { slug: "gemini-4-carbon", isDefault: true, aliases: [ANTIGRAVITY_DEFAULT_MODEL] },
          ]),
          driver: "antigravity",
        },
      ],
    } as unknown as ServerConfig;
    expect(scheduledTaskDefaultModel(withAlias, null)).toBeNull();
  });

  // Clients drifted on these: Nitro kept a signed-out default, web offered hidden models.
  it("skips defaults and models a new task could not run or the picker hides", () => {
    const drifted = {
      settings: {
        ...TEST_SETTINGS,
        defaultModelSelection: { instanceId: claude, model: "opus" },
        providerModelPreferences: { [codex]: { hiddenModels: ["hidden"], modelOrder: [] } },
      },
      providers: [
        provider(claude, [{ slug: "opus" }], { auth: { status: "unauthenticated" } }),
        provider(codex, [
          { slug: "legacy", isLegacy: true },
          { slug: "hidden", isDefault: true },
          { slug: "listed" },
        ]),
      ],
    } as unknown as ServerConfig;
    expect(scheduledTaskDefaultModel(drifted, null)).toEqual({
      instanceId: codex,
      model: "listed",
    });
    const retiredNativeDefault = {
      settings: {
        ...TEST_SETTINGS,
        defaultModelSelection: { instanceId: claude, model: "retired-native-model" },
      },
      providers: [provider(claude, [{ slug: "current-native-model", isDefault: true }])],
    } as unknown as ServerConfig;
    expect(scheduledTaskDefaultModel(retiredNativeDefault, null)).toEqual({
      instanceId: claude,
      model: "current-native-model",
    });
  });

  it("skips a saved default the user hid, unless it is a custom model", () => {
    const withSavedDefault = (isCustom: boolean) =>
      ({
        settings: {
          ...TEST_SETTINGS,
          defaultModelSelection: { instanceId: codex, model: "hidden" },
          providerModelPreferences: { [codex]: { hiddenModels: ["hidden"], modelOrder: [] } },
        },
        providers: [
          provider(claude, [{ slug: "other-provider", isDefault: true }]),
          provider(codex, [
            { slug: "hidden", isCustom },
            { slug: "listed", isDefault: true },
          ]),
        ],
      }) as unknown as ServerConfig;
    expect(scheduledTaskDefaultModel(withSavedDefault(true), null)?.model).toBe("hidden");
    expect(scheduledTaskDefaultModel(withSavedDefault(false), null)?.model).toBe("listed");
  });

  it("keeps a saved custom model out of the native CLI roster", () => {
    const customModels = ["gpt-team"];
    const beforeRefresh = {
      settings: {
        ...TEST_SETTINGS,
        defaultModelSelection: { instanceId: codex, model: "gpt-team" },
        providerModelPreferences: { [codex]: { hiddenModels: ["gpt-team"], modelOrder: [] } },
        providerInstances: {
          [codex]: { driver: "claudeAgent", enabled: true, config: { customModels } },
        },
      },
      providers: [provider(codex, [{ slug: "gpt-other", isDefault: true }])],
    } as unknown as ServerConfig;
    expect(scheduledTaskDefaultModel(beforeRefresh, null)?.model).toBe("gpt-other");
  });
});
