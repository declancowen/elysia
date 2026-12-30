import { canUpdateProvider } from "@elysiatools/client-runtime/provider-update";
import { describe, expect, it, vi } from "vite-plus/test";
import { ProviderDriverKind, ProviderInstanceId } from "@elysiatools/contracts/providerInstance";
import { type ServerProvider } from "@elysiatools/contracts/server";
import {
  canOneClickUpdateProviderCandidate,
  isProviderUpdateCandidate,
  isProviderSettingsUpdateCandidate,
  type ProviderUpdateCandidate,
} from "@elysiatools/client-runtime/provider-update-all";
import {
  canOfferProviderUpdate,
  collectProviderUpdateCandidates,
  getProviderUpdateCompletionToastView,
  getProviderUpdateInitialToastView,
  getProviderUpdateProgressToastView,
  getProviderUpdateRunToastView,
  getProviderUpdateSidebarPillView,
  matchesProviderUpdateCheck,
  providerUpdateNotificationKey,
  providerUpdateTargetName,
  reuseProviderUpdateCandidates,
} from "./ProviderUpdateLaunchNotification.logic";
import { EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";

const forkPolicy = vi.hoisted(() => ({ elysia: false }));
vi.mock("@elysiatools/contracts/forkPolicy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@elysiatools/contracts/forkPolicy")>()),
  isEnabledProviderDriver: (kind: string) => !forkPolicy.elysia || kind === "claudeAgent",
}));

const checkedAt = "2026-04-23T10:00:00.000Z";
const sessionStartedAt = "2026-04-23T09:59:00.000Z";
const laterCheckedAt = "2026-04-23T10:01:00.000Z";

const driver = (value: string) => ProviderDriverKind.make(value);
const instanceId = (value: string) => ProviderInstanceId.make(value);

function provider(input: {
  readonly driver: ReturnType<typeof ProviderDriverKind.make>;
  readonly instanceId?: ReturnType<typeof ProviderInstanceId.make>;
  readonly enabled?: boolean;
  readonly version?: string | null;
  readonly latestVersion?: string | null;
  readonly canUpdate?: boolean;
  readonly updateCommand?: string | null;
  readonly updateState?: ServerProvider["updateState"];
  readonly advisoryStatus?: NonNullable<ServerProvider["versionAdvisory"]>["status"];
}): ServerProvider {
  const result: ServerProvider = {
    instanceId: input.instanceId ?? instanceId(String(input.driver)),
    driver: input.driver,
    enabled: input.enabled ?? true,
    installed: true,
    version: input.version ?? "1.0.0",
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt,
    models: [],
    slashCommands: [],
    skills: [],
    versionAdvisory: {
      status: input.advisoryStatus ?? "behind_latest",
      currentVersion: input.version ?? "1.0.0",
      latestVersion: "latestVersion" in input ? input.latestVersion : "1.1.0",
      updateCommand: "updateCommand" in input ? input.updateCommand : "npm install -g provider",
      canUpdate: input.canUpdate ?? true,
      checkedAt,
      message: "Update available.",
    },
  };

  if (input.updateState) {
    return { ...result, updateState: input.updateState };
  }

  return result;
}

function updateCandidate(input: Parameters<typeof provider>[0]): ProviderUpdateCandidate {
  return provider(input) as ProviderUpdateCandidate;
}

describe("provider update launch notification logic", () => {
  it("keeps update targets across check-time refreshes until the chosen instance changes", () => {
    const a = provider({ driver: driver("codex"), instanceId: instanceId("codex-a") });
    const b = provider({ driver: driver("codex"), instanceId: instanceId("codex-b") });
    const at = (id: string, time: string): ServerProvider => ({
      ...(id === "codex-a" ? a : b),
      checkedAt: time,
    });
    const first = reuseProviderUpdateCandidates(null, [
      at("codex-a", laterCheckedAt),
      at("codex-b", checkedAt),
    ]);
    expect(first.map((candidate) => candidate.instanceId)).toEqual(["codex-a"]);

    const refreshedA = reuseProviderUpdateCandidates(first, [
      at("codex-a", "2026-04-23T10:01:30.000Z"),
      at("codex-b", checkedAt),
    ]);
    expect(refreshedA).toBe(first);

    const refreshedB = reuseProviderUpdateCandidates(refreshedA, [
      at("codex-a", "2026-04-23T10:01:30.000Z"),
      at("codex-b", "2026-04-23T10:02:00.000Z"),
    ]);
    expect(refreshedB.map((candidate) => candidate.instanceId)).toEqual(["codex-b"]);
  });

  it("offers one-click updates for a managed runtime that has no update command", () => {
    const candidate = updateCandidate({
      driver: driver("antigravity"),
      latestVersion: "1.5.18",
      updateCommand: null,
    });
    const manual = updateCandidate({
      driver: driver("antigravity"),
      latestVersion: "1.5.18",
      canUpdate: false,
      updateCommand: null,
    });

    expect(canOneClickUpdateProviderCandidate(candidate, [candidate])).toBe(true);
    expect(canOneClickUpdateProviderCandidate(manual, [manual])).toBe(false);
    expect(canUpdateProvider(candidate)).toBe(true);
    expect(canUpdateProvider(manual)).toBe(false);
  });

  it("shows a newer success before falling back to an older failure", () => {
    const providers = [
      provider({
        driver: driver("claudeAgent"),
        updateState: {
          status: "failed",
          startedAt: checkedAt,
          finishedAt: checkedAt,
          message: "Update command exited with code 1.",
          output: null,
        },
      }),
      provider({
        driver: driver("codex"),
        version: "1.2.0",
        latestVersion: "1.2.0",
        advisoryStatus: "current",
        updateState: {
          status: "succeeded",
          startedAt: laterCheckedAt,
          finishedAt: laterCheckedAt,
          message: "Provider updated.",
          output: null,
        },
      }),
    ] satisfies ReadonlyArray<ServerProvider>;

    const successView = getProviderUpdateSidebarPillView(providers, {
      visibleAfterIso: sessionStartedAt,
    });
    expect(successView).toMatchObject({
      key: "succeeded:codex:2026-04-23T10:01:00.000Z:Provider updated.",
      tone: "success",
      title: "Codex updated: v1.2.0",
    });

    const failureView = getProviderUpdateSidebarPillView(providers, {
      visibleAfterIso: sessionStartedAt,
      dismissedKeys: new Set(["succeeded:codex:2026-04-23T10:01:00.000Z:Provider updated."]),
    });
    expect(failureView).toMatchObject({
      key: "failed:claudeAgent:2026-04-23T10:00:00.000Z:Update command exited with code 1.",
      tone: "error",
      title: "Elysia CLI v1.1.0 update failed",
    });
  });

  it("does not count an already dismissed success again when another provider updates", () => {
    const claudeUpdated = provider({
      driver: driver("claudeAgent"),
      version: "1.1.0",
      latestVersion: "1.1.0",
      advisoryStatus: "current",
      updateState: {
        status: "succeeded",
        startedAt: checkedAt,
        finishedAt: checkedAt,
        message: "Provider updated.",
        output: null,
      },
    });
    const claudeView = getProviderUpdateSidebarPillView([claudeUpdated], {
      visibleAfterIso: sessionStartedAt,
    });
    expect(claudeView).toMatchObject({ title: "Elysia CLI updated: v1.1.0" });

    const bothUpdated = [
      claudeUpdated,
      provider({
        driver: driver("codex"),
        version: "1.2.0",
        latestVersion: "1.2.0",
        advisoryStatus: "current",
        updateState: {
          status: "succeeded",
          startedAt: laterCheckedAt,
          finishedAt: laterCheckedAt,
          message: "Provider updated.",
          output: null,
        },
      }),
    ];
    const codexView = getProviderUpdateSidebarPillView(bothUpdated, {
      visibleAfterIso: sessionStartedAt,
      dismissedKeys: new Set(claudeView?.dismissKeys),
    });
    expect(codexView).toMatchObject({ tone: "success", title: "Codex updated: v1.2.0" });

    const groupedView = getProviderUpdateSidebarPillView(bothUpdated, {
      visibleAfterIso: sessionStartedAt,
    });
    expect(groupedView).toMatchObject({ title: "2 providers updated" });
    expect(
      getProviderUpdateSidebarPillView(bothUpdated, {
        visibleAfterIso: sessionStartedAt,
        dismissedKeys: new Set(groupedView?.dismissKeys),
      }),
    ).toBeNull();
  });

  it("distinguishes native Elysia and Claude runtime update targets", () => {
    expect(providerUpdateTargetName({ driver: driver("claudeAgent") })).toBe("Elysia CLI");
    expect(
      providerUpdateTargetName({ driver: driver("claudeAgent"), updateTarget: "runtime" }),
    ).toBe("Claude CLI");
  });

  it("only offers the Elysia driver under the production fork policy", () => {
    forkPolicy.elysia = true;
    try {
      const elysia = provider({ driver: driver("claudeAgent") });
      const codex = provider({ driver: driver("codex") });
      expect(isProviderUpdateCandidate(elysia)).toBe(true);
      expect(isProviderUpdateCandidate(codex)).toBe(false);
      expect(collectProviderUpdateCandidates([elysia, codex])).toEqual([elysia]);
    } finally {
      forkPolicy.elysia = false;
    }
  });

  it("detects enabled providers with a latest-version advisory", () => {
    expect(isProviderUpdateCandidate(provider({ driver: driver("codex") }))).toBe(true);
    expect(isProviderUpdateCandidate(provider({ driver: driver("codex"), enabled: false }))).toBe(
      false,
    );
    expect(
      isProviderUpdateCandidate(
        provider({ driver: driver("codex"), advisoryStatus: "current", latestVersion: null }),
      ),
    ).toBe(false);
    expect(
      isProviderUpdateCandidate(provider({ driver: driver("codex"), latestVersion: null })),
    ).toBe(false);
  });

  it("deduplicates multi-instance provider candidates by driver", () => {
    expect(
      collectProviderUpdateCandidates([
        provider({
          driver: driver("codex"),
          instanceId: instanceId("codex_personal"),
          latestVersion: "1.1.0",
        }),
        provider({
          driver: driver("codex"),
          instanceId: instanceId("codex"),
          latestVersion: "1.1.0",
        }),
        provider({ driver: driver("cursor"), latestVersion: "0.3.0" }),
      ]),
    ).toHaveLength(2);
  });

  it("disables one-click updates when provider instances disagree on the update command", () => {
    const candidate = updateCandidate({
      driver: driver("claudeAgent"),
      instanceId: instanceId("claude_personal"),
      latestVersion: "2.1.123",
    });

    expect(
      canOneClickUpdateProviderCandidate(candidate, [
        candidate,
        provider({
          driver: driver("claudeAgent"),
          instanceId: instanceId("claude_work"),
          latestVersion: "2.1.123",
          canUpdate: true,
          updateCommand: "bun add -g @anthropic-ai/claude-code@latest",
        }),
      ]),
    ).toBe(false);
  });

  it("keeps one-click updates enabled when sibling instances are already current", () => {
    const candidate = updateCandidate({
      driver: driver("claudeAgent"),
      instanceId: instanceId("claude_personal"),
      latestVersion: "2.1.123",
      updateCommand: "npm install -g @anthropic-ai/claude-code@latest",
    });

    expect(
      canOneClickUpdateProviderCandidate(candidate, [
        candidate,
        provider({
          driver: driver("claudeAgent"),
          instanceId: instanceId("claude_work"),
          version: "2.1.123",
          latestVersion: "2.1.123",
          advisoryStatus: "current",
          canUpdate: false,
          updateCommand: null,
        }),
      ]),
    ).toBe(true);
    expect(
      canOneClickUpdateProviderCandidate(candidate, [
        candidate,
        provider({
          driver: driver("claudeAgent"),
          instanceId: instanceId("claude_work"),
          version: "2.1.123",
          latestVersion: "2.1.123",
          advisoryStatus: "current",
          canUpdate: false,
          updateCommand: null,
        }),
      ]),
    ).toBe(true);
  });

  it("keeps provider settings available while an update is already running", () => {
    const candidate = updateCandidate({
      driver: driver("codex"),
      updateState: {
        status: "running",
        startedAt: checkedAt,
        finishedAt: null,
        message: "Updating provider.",
        output: null,
      },
    });

    expect(isProviderSettingsUpdateCandidate(candidate)).toBe(true);
    expect(canOneClickUpdateProviderCandidate(candidate, [candidate])).toBe(false);
  });

  it("builds a notification key from provider latest versions", () => {
    const codex = updateCandidate({
      driver: driver("codex"),
      version: "1.0.0",
      latestVersion: "1.1.0",
    });
    const cursor = updateCandidate({
      driver: driver("cursor"),
      version: "0.2.0",
      latestVersion: "0.3.0",
    });

    expect(providerUpdateNotificationKey([codex, cursor])).toBe("codex:1.1.0|cursor:0.3.0");
    expect(providerUpdateNotificationKey([])).toBeNull();
  });

  it("keeps the same notification key while the published update version is unchanged", () => {
    const first = updateCandidate({
      driver: driver("codex"),
      version: "1.0.0",
      latestVersion: "1.2.0",
    });
    const second = updateCandidate({
      driver: driver("codex"),
      version: "1.1.0",
      latestVersion: "1.2.0",
    });
    const nextPublishedVersion = updateCandidate({
      driver: driver("codex"),
      version: "1.1.0",
      latestVersion: "1.3.0",
    });

    expect(providerUpdateNotificationKey([first])).toBe(providerUpdateNotificationKey([second]));
    expect(providerUpdateNotificationKey([nextPublishedVersion])).not.toBe(
      providerUpdateNotificationKey([first]),
    );
  });

  it("describes a single one-click update", () => {
    const view = getProviderUpdateInitialToastView({
      updateProviders: [updateCandidate({ driver: driver("codex"), latestVersion: "1.1.0" })],
      oneClickProviders: [updateCandidate({ driver: driver("codex"), latestVersion: "1.1.0" })],
    });

    expect(view).toMatchObject({
      phase: "initial",
      type: "warning",
      title: "Codex update",
      description: "v1.1.0 is available.",
    });
  });

  it("describes settings-only updates without one-click support", () => {
    const view = getProviderUpdateInitialToastView({
      updateProviders: [
        updateCandidate({ driver: driver("codex") }),
        updateCandidate({ driver: driver("cursor") }),
      ],
      oneClickProviders: [],
    });

    expect(view.description).toBe("2 updates are available. Update in provider settings.");
  });

  it("keeps the runtime name and version on separate short lines", () => {
    const candidate = {
      ...updateCandidate({ driver: driver("claudeAgent"), latestVersion: "2.1.299" }),
      updateTarget: "runtime" as const,
    };
    expect(
      getProviderUpdateInitialToastView({
        updateProviders: [candidate],
        oneClickProviders: [candidate],
      }),
    ).toMatchObject({
      title: "Claude CLI update",
      description: "v2.1.299 is available.",
    });
  });

  it("sends installs the server cannot update to the tool that installed them", () => {
    const manual = { canUpdate: false, updateCommand: null };
    expect(
      getProviderUpdateInitialToastView({
        updateProviders: [updateCandidate({ driver: driver("codex"), ...manual })],
        oneClickProviders: [],
      }).description,
    ).toBe("Update Codex with the app or tool that installed it.");
    expect(
      getProviderUpdateInitialToastView({
        updateProviders: [
          updateCandidate({ driver: driver("codex"), ...manual }),
          updateCandidate({ driver: driver("cursor") }),
        ],
        oneClickProviders: [],
      }).description,
    ).toBe(
      "Grok Build can be updated from provider settings. Update Codex with the app or tool that installed it.",
    );
    const oneClick = updateCandidate({ driver: driver("claudeAgent") });
    expect(
      getProviderUpdateInitialToastView({
        updateProviders: [oneClick, updateCandidate({ driver: driver("codex"), ...manual })],
        oneClickProviders: [oneClick],
      }).description,
    ).toBe(
      "Install the update now or review provider settings. Update Codex with the app or tool that installed it.",
    );
  });

  it("uses server update state for running progress", () => {
    const view = getProviderUpdateProgressToastView({
      providers: [
        provider({
          driver: driver("codex"),
          updateState: {
            status: "running",
            startedAt: checkedAt,
            finishedAt: null,
            message: "Updating provider.",
            output: null,
          },
        }),
      ],
      providerCount: 1,
    });

    expect(view).toMatchObject({
      phase: "running",
      type: "loading",
      title: "Updating provider",
    });
  });

  it("reoffers a dismissed native CLI update only after a manual check confirms it", () => {
    const key = providerUpdateNotificationKey([
      updateCandidate({ driver: driver("claudeAgent") }),
    ])!;
    const state = { key, dismissedKeys: new Set([key]), seenKeys: new Set([key]) };
    const environmentId = EnvironmentId.make("local");
    const check = { environmentId, key };
    expect(canOfferProviderUpdate({ ...state, manuallyChecked: false })).toBe(false);
    expect(
      canOfferProviderUpdate({
        ...state,
        manuallyChecked: matchesProviderUpdateCheck(check, null, environmentId, key),
      }),
    ).toBe(true);
    expect(matchesProviderUpdateCheck(check, check, environmentId, key)).toBe(false);
    expect(matchesProviderUpdateCheck(check, null, EnvironmentId.make("remote"), key)).toBe(false);
    expect(matchesProviderUpdateCheck(check, null, environmentId, null)).toBe(false);
  });

  it("uses server failure state for failed progress", () => {
    const view = getProviderUpdateProgressToastView({
      providers: [
        provider({
          driver: driver("codex"),
          updateState: {
            status: "failed",
            startedAt: checkedAt,
            finishedAt: checkedAt,
            message: "command failed",
            output: "stderr",
          },
        }),
      ],
      providerCount: 1,
    });

    expect(view).toMatchObject({
      phase: "failed",
      type: "error",
      title: "Provider update failed",
      description: "command failed",
    });
  });

  it("keeps unchanged providers actionable from settings", () => {
    const view = getProviderUpdateProgressToastView({
      providers: [
        provider({
          driver: driver("cursor"),
          updateState: {
            status: "unchanged",
            startedAt: checkedAt,
            finishedAt: checkedAt,
            message: "still old",
            output: null,
          },
        }),
      ],
      providerCount: 1,
    });

    expect(view).toMatchObject({
      phase: "unchanged",
      type: "warning",
      title: "Provider still needs an update",
      description: "Grok Build still appears outdated. Check provider settings for details.",
    });
  });

  it("marks progress succeeded once every attempted provider is no longer outdated", () => {
    const view = getProviderUpdateProgressToastView({
      providers: [
        provider({
          driver: driver("codex"),
          version: "1.1.0",
          latestVersion: "1.1.0",
          advisoryStatus: "current",
          updateState: {
            status: "succeeded",
            startedAt: checkedAt,
            finishedAt: checkedAt,
            message: "Provider updated.",
            output: null,
          },
        }),
      ],
      providerCount: 1,
    });

    expect(view).toMatchObject({
      phase: "succeeded",
      type: "success",
      title: "Provider updated",
      description: "New sessions will use the updated provider.",
      dismissAfterVisibleMs: 3_000,
    });
  });

  it("reports a transport failure from the update request", () => {
    const target = provider({ driver: driver("claudeAgent") });
    expect(
      getProviderUpdateCompletionToastView([
        { provider: target, result: AsyncResult.failure(Cause.die(new Error("WebSocket closed"))) },
      ]),
    ).toMatchObject({ phase: "failed", description: "WebSocket closed" });
  });

  it("requires confirmation for the requested CLI even if its runtime update succeeded", () => {
    const updateState = {
      status: "succeeded" as const,
      startedAt: checkedAt,
      finishedAt: checkedAt,
      message: "Provider updated.",
      output: null,
    };
    const target = provider({ driver: driver("claudeAgent"), advisoryStatus: "current" });
    const snapshot = {
      ...target,
      runtimeVersion: "2.1.311",
      runtimeUpdateState: updateState,
    };
    const completion = (value: ServerProvider) =>
      getProviderUpdateCompletionToastView([
        { provider: target, result: AsyncResult.success({ providers: [value] }) },
      ]);

    expect(completion(snapshot)).toMatchObject({ phase: "failed" });
    expect(completion({ ...snapshot, updateState })).toMatchObject({ phase: "succeeded" });
    expect(
      completion({ ...snapshot, updateState, instanceId: instanceId("claudeAgent_other") }),
    ).toMatchObject({ phase: "failed" });
  });

  it("summarizes active provider updates for the sidebar pill", () => {
    const view = getProviderUpdateSidebarPillView([
      provider({
        driver: driver("codex"),
        updateState: {
          status: "running",
          startedAt: checkedAt,
          finishedAt: null,
          message: "Updating provider.",
          output: null,
        },
      }),
      provider({
        driver: driver("cursor"),
        updateState: {
          status: "queued",
          startedAt: null,
          finishedAt: null,
          message: "Waiting for another provider update to finish.",
          output: null,
        },
      }),
    ]);

    expect(view).toMatchObject({
      tone: "loading",
      title: "Updating 2 providers",
      description: "Codex and Grok Build updates are in progress.",
    });
  });

  it("uses the provider name for single active sidebar pill updates", () => {
    const view = getProviderUpdateSidebarPillView([
      provider({
        driver: driver("codex"),
        updateState: {
          status: "running",
          startedAt: checkedAt,
          finishedAt: null,
          message: "Updating provider.",
          output: null,
        },
      }),
    ]);

    expect(view).toMatchObject({
      key: "loading:codex:running",
      tone: "loading",
      title: "Updating Codex",
      description: "Codex update in progress.",
    });
  });

  it("shows the active sidebar pill for an update on a non-default instance", () => {
    const view = getProviderUpdateSidebarPillView([
      provider({ driver: driver("claudeAgent") }),
      provider({
        driver: driver("claudeAgent"),
        instanceId: instanceId("claude_work"),
        updateState: {
          status: "running",
          startedAt: checkedAt,
          finishedAt: null,
          message: "Updating provider.",
          output: null,
        },
      }),
    ]);

    expect(view).toMatchObject({
      key: "loading:claudeAgent:running",
      tone: "loading",
      title: "Updating Elysia CLI",
      description: "Elysia CLI update in progress.",
    });
  });

  it("shows the latest terminal sidebar pill across instances of a driver", () => {
    const view = getProviderUpdateSidebarPillView(
      [
        provider({
          driver: driver("claudeAgent"),
          updateState: {
            status: "failed",
            startedAt: checkedAt,
            finishedAt: checkedAt,
            message: "Update command exited with code 1.",
            output: null,
          },
        }),
        provider({
          driver: driver("claudeAgent"),
          instanceId: instanceId("claude_work"),
          version: "1.1.0",
          latestVersion: "1.1.0",
          advisoryStatus: "current",
          updateState: {
            status: "succeeded",
            startedAt: laterCheckedAt,
            finishedAt: laterCheckedAt,
            message: "Provider updated.",
            output: null,
          },
        }),
      ],
      { visibleAfterIso: sessionStartedAt },
    );

    expect(view).toMatchObject({
      key: "succeeded:claudeAgent:2026-04-23T10:01:00.000Z:Provider updated.",
      tone: "success",
      title: "Elysia CLI updated: v1.1.0",
    });
  });

  it("uses the provider name for single failed sidebar pill updates", () => {
    const view = getProviderUpdateSidebarPillView(
      [
        provider({
          driver: driver("claudeAgent"),
          updateState: {
            status: "failed",
            startedAt: checkedAt,
            finishedAt: checkedAt,
            message: "Update command exited with code 1.",
            output: null,
          },
        }),
      ],
      { visibleAfterIso: sessionStartedAt },
    );

    expect(view).toMatchObject({
      key: "failed:claudeAgent:2026-04-23T10:00:00.000Z:Update command exited with code 1.",
      tone: "error",
      title: "Elysia CLI v1.1.0 update failed",
      description: "Update command exited with code 1.",
      dismissible: true,
    });
  });

  it("shows a short-lived success sidebar pill after a single provider update succeeds", () => {
    const view = getProviderUpdateSidebarPillView(
      [
        provider({
          driver: driver("codex"),
          version: "1.1.0",
          latestVersion: "1.1.0",
          advisoryStatus: "current",
          updateState: {
            status: "succeeded",
            startedAt: checkedAt,
            finishedAt: checkedAt,
            message: "Provider updated.",
            output: null,
          },
        }),
      ],
      { visibleAfterIso: sessionStartedAt },
    );

    expect(view).toMatchObject({
      key: "succeeded:codex:2026-04-23T10:00:00.000Z:Provider updated.",
      tone: "success",
      title: "Codex updated: v1.1.0",
      description: "New sessions will use the updated provider.",
      dismissAfterVisibleMs: 3_000,
    });
  });

  it("keeps unchanged sidebar pill states dismissible", () => {
    const view = getProviderUpdateSidebarPillView(
      [
        provider({
          driver: driver("cursor"),
          updateState: {
            status: "unchanged",
            startedAt: checkedAt,
            finishedAt: checkedAt,
            message: "still old",
            output: null,
          },
        }),
      ],
      { visibleAfterIso: sessionStartedAt },
    );

    expect(view).toMatchObject({
      key: "unchanged:cursor:2026-04-23T10:00:00.000Z:still old",
      tone: "warning",
      title: "Grok Build still needs an update",
      dismissible: true,
    });
  });

  it("does not show sidebar terminal states from before the current app session", () => {
    expect(
      getProviderUpdateSidebarPillView(
        [
          provider({
            driver: driver("codex"),
            updateState: {
              status: "failed",
              startedAt: checkedAt,
              finishedAt: checkedAt,
              message: "command failed",
              output: "stderr",
            },
          }),
        ],
        { visibleAfterIso: "2026-04-23T10:00:01.000Z" },
      ),
    ).toBeNull();
  });
});

it("does not offer incompatible latest versions and restores suggestions after policy relaxation", () => {
  const installed = provider({ driver: driver("codex") });
  for (const latestVersionStatus of ["broken", "unsupported", "supported", "unknown"] as const) {
    const snapshot: ServerProvider = {
      ...installed,
      compatibilityAdvisory: {
        status: "supported",
        latestVersionStatus,
        message: null,
        recommendedRange: null,
        recommendedVersion: null,
      },
    };
    const expected = latestVersionStatus === "supported" || latestVersionStatus === "unknown";
    expect(isProviderUpdateCandidate(snapshot)).toBe(expected);
    expect(canUpdateProvider(snapshot)).toBe(expected);
  }
});

describe("getProviderUpdateRunToastView", () => {
  const updateState = (
    status: "succeeded" | "failed",
    message: string,
  ): ServerProvider["updateState"] => ({
    status,
    startedAt: checkedAt,
    finishedAt: laterCheckedAt,
    message,
    output: null,
  });
  const run = (
    machineLabel: string,
    providerDriver: string,
    result: Parameters<typeof getProviderUpdateRunToastView>[0][number]["result"],
  ) => ({
    environmentId: EnvironmentId.make(machineLabel),
    machineLabel,
    driver: driver(providerDriver),
    instanceId: instanceId(providerDriver),
    result,
  });

  it("preserves the local server restart instruction after a successful update", () => {
    const message =
      "OpenCode CLI updated. Restart the configured local OpenCode server to use the new version.";
    const updated = {
      ...provider({
        driver: driver("opencode"),
        version: "2.1.2",
        advisoryStatus: "current",
        updateState: updateState("succeeded", message),
      }),
      installedVersion: "2.2.5",
    };
    expect(
      getProviderUpdateRunToastView([
        run("Linux", "opencode", AsyncResult.success({ providers: [updated] })),
        run("Laptop", "opencode", AsyncResult.success({ providers: [updated] })),
      ]),
    ).toMatchObject({
      type: "success",
      description: `Linux · OpenCode: ${message}\nLaptop · OpenCode: ${message}`,
    });
    expect(
      getProviderUpdateSidebarPillView([updated], {
        visibleAfterIso: sessionStartedAt,
      }),
    ).toMatchObject({ title: "OpenCode updated: v2.2.5", description: message });

    const restarted = { ...updated, version: "2.2.5" };
    expect(
      getProviderUpdateRunToastView([
        run("Linux", "opencode", AsyncResult.success({ providers: [restarted] })),
      ]),
    ).toMatchObject({ description: "New sessions will use the updated provider." });
  });

  it("lists every failed update and ignores interrupted ones", () => {
    const view = getProviderUpdateRunToastView([
      run(
        "Mac Studio",
        "codex",
        AsyncResult.success({
          providers: [
            provider({
              driver: driver("codex"),
              updateState: updateState("succeeded", "Provider updated."),
            }),
          ],
        }),
      ),
      run(
        "Mac Studio",
        "claudeAgent",
        AsyncResult.success({
          providers: [
            provider({
              driver: driver("claudeAgent"),
              updateState: updateState("failed", "npm exited with code 1."),
            }),
          ],
        }),
      ),
      run("Laptop", "codex", AsyncResult.failure(Cause.die(new Error("WebSocket closed")))),
      run("Server", "codex", AsyncResult.failure(Cause.interrupt())),
    ]);

    expect(view).toEqual({
      type: "error",
      title: "2 of 3 provider updates failed",
      description:
        "Mac Studio · Elysia CLI: npm exited with code 1.\nLaptop · Codex: WebSocket closed",
    });
  });
});
