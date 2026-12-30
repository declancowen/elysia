import { EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@elysiatools/contracts/providerInstance";
import { type ServerProvider } from "@elysiatools/contracts/server";
import { render } from "../../../test/render";
import { describe, expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { ProviderInstanceDetail } from "./ProviderInstanceDetail";
import { ProviderInstanceRow } from "./ProviderInstanceRow";
import { providerClients } from "./providerDriverMeta";

const driver = ProviderDriverKind.make("claudeAgent");

function provider(overrides: Partial<ServerProvider>): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make("claudeAgent"),
    driver,
    enabled: true,
    installed: true,
    version: "1.0.0",
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-08-27T12:00:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
    ...overrides,
  };
}

async function renderCard(liveProvider: ServerProvider, mode: "list" | "editor") {
  return render(
    mode === "list" ? (
      <ProviderInstanceRow
        instance={{ driver, enabled: true }}
        provider={liveProvider}
        projectOverride={undefined}
        isUpdateDispatching={false}
        selected={false}
        onSelect={() => {}}
      />
    ) : (
      <ProviderInstanceDetail
        instanceId={liveProvider.instanceId}
        instance={{ driver, enabled: true }}
        driverOption={providerClients.get(driver)}
        environmentId={EnvironmentId.make("provider-detail-test")}
        provider={liveProvider}
        readOnly={false}
        canWriteSettings
        projectOverride={undefined}
        secretSources={[]}
        account={() => null}
        managedRuntime={null}
        isUpdateDispatching={false}
        onRemove={undefined}
        programActions={[]}
        onRunUpdate={undefined}
        onAcceptUrlAuth={undefined}
        onUpdate={async () => true}
        hiddenModels={[]}
        favoriteModels={[]}
        modelOrder={[]}
        onHiddenModelsChange={async () => true}
        onFavoriteModelsChange={() => undefined}
        onToggleFavorite={() => undefined}
        onModelOrderChange={() => undefined}
      />
    ),
  );
}

describe("ProviderInstanceDetail", () => {
  it("hides the account email until the user reveals it, and hides it again", async () => {
    await using screen = await renderCard(
      provider({ auth: { status: "authenticated", email: "developer@example.com" } }),
      "editor",
    );
    expect(screen.container.textContent).not.toContain("developer@example.com");

    const toggle = screen.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Toggle account email visibility"]',
    )!;
    await userEvent.click(toggle);
    expect(toggle.textContent).toBe("developer@example.com");

    await userEvent.click(toggle);
    expect(screen.container.textContent).not.toContain("developer@example.com");
  });

  it.each(["list", "editor"] as const)(
    "surfaces a failed probe message in the %s",
    async (mode) => {
      await using screen = await renderCard(
        provider({
          version: null,
          status: "error",
          auth: { status: "unknown" },
          message:
            "Codex app-server provider probe failed: Cannot create Codex shadow home entry 'auth.json' because '/home/me/.codex-t3/work/auth.json' already exists and is not a symlink.",
        }),
        mode,
      );
      expect(screen.container.textContent).toContain("Unavailable");
      if (mode === "editor") expect(screen.container.textContent).toContain("is not a symlink");
    },
  );
});
