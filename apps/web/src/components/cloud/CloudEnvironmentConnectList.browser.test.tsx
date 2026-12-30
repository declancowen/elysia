import { RelayConnectionTarget } from "@elysiatools/client-runtime/connection";
import { act, fakeTimers, render as renderUi } from "../../../test/render";
import { type Discovery } from "@elysiatools/client-runtime/relay";
import { type AtomCommandResult } from "@elysiatools/client-runtime/state/runtime";
import { EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import { ORCHESTRATION_PROTOCOL_VERSION } from "@elysiatools/contracts/environment";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { CloudEnvironmentConnectRows } from "./CloudEnvironmentConnectList";

type DiscoveredEnvironments = Discovery.RelayEnvironmentDiscoveryState["environments"];

const discovery = vi.hoisted(() => ({
  state: null as Discovery.RelayEnvironmentDiscoveryState | null,
  listeners: new Set<() => void>(),
  refresh: vi.fn<() => Promise<AtomCommandResult<void, never>>>(),
  register: vi.fn(),
  listEnvironments: vi.fn<() => Promise<DiscoveredEnvironments>>(),
}));

vi.mock(import("~/state/use-atom-command"), async (original) => {
  const { relayEnvironmentDiscovery } = await import("~/state/relay");
  return {
    ...(await original()),
    useAtomCommand: ((command: unknown) =>
      command === relayEnvironmentDiscovery.refresh
        ? discovery.refresh
        : discovery.register) as never,
  };
});
vi.mock(import("~/state/environments"), async (original) => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => {
    discovery.listeners.add(listener);
    return () => discovery.listeners.delete(listener);
  };
  const read = () => {
    if (discovery.state === null) throw new Error("Discovery fixture is not initialized");
    return discovery.state;
  };
  return {
    ...(await original()),
    useRelayEnvironmentDiscovery: () => useSyncExternalStore(subscribe, read, read),
  };
});

const newMachineId = EnvironmentId.make("new-computer");
const linkedMachines: DiscoveredEnvironments = new Map([
  [
    newMachineId,
    {
      environment: {
        environmentId: newMachineId,
        label: "Work laptop",
        endpoint: {
          httpBaseUrl: "https://relay.example.test",
          wsBaseUrl: "wss://relay.example.test/ws",
          providerKind: "manual",
        },
        linkedAt: "2026-09-05T12:00:00.000Z",
      },
      availability: "online",
      status: Option.none(),
      error: Option.none(),
    },
  ],
]);

async function setup() {
  const stack = new AsyncDisposableStack();
  stack.use(fakeTimers());
  let visibility: DocumentVisibilityState = "visible";
  const visibilitySpy = vi
    .spyOn(document, "visibilityState", "get")
    .mockImplementation(() => visibility);
  stack.defer(() => visibilitySpy.mockRestore());

  discovery.listeners.clear();
  discovery.state = {
    environments: new Map(),
    refreshing: false,
    offline: false,
    listed: true,
    error: Option.none(),
  };
  discovery.listEnvironments.mockReset().mockResolvedValue(new Map());
  discovery.register.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  discovery.refresh.mockReset().mockImplementation(async () => {
    publish({
      environments: new Map(),
      refreshing: true,
      offline: false,
      listed: true,
      error: Option.none(),
    });
    const environments = await discovery.listEnvironments();
    publish({
      environments,
      refreshing: false,
      offline: false,
      listed: true,
      error: Option.none(),
    });
    return AsyncResult.success(undefined);
  });

  const screen = await renderUi(null);
  stack.use(screen);
  const { container } = screen;

  function publish(state: Discovery.RelayEnvironmentDiscoveryState) {
    discovery.state = state;
    for (const listener of discovery.listeners) listener();
  }

  async function render(element: React.ReactElement) {
    await act(async () => screen.rerender(element));
  }

  async function mount(refreshWhileEmpty = true) {
    await render(
      <CloudEnvironmentConnectRows
        primaryEnvironmentId={null}
        savedEnvironments={[]}
        showSavedEnvironments
        refreshWhileEmpty={refreshWhileEmpty}
        empty={<p>Waiting for your computer to connect.</p>}
      />,
    );
  }

  const text = () => container.textContent ?? "";
  const button = () =>
    [...container.querySelectorAll("button")].find((element) => element.textContent !== "");
  const checkbox = () => container.querySelector<HTMLElement>('[role="checkbox"]')!;
  const checked = () => checkbox().getAttribute("aria-checked") === "true";
  const toggle = () => act(async () => checkbox().click());
  function setVisibility(next: DocumentVisibilityState) {
    visibility = next;
    document.dispatchEvent(new Event("visibilitychange"));
  }

  async function advance(milliseconds: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(milliseconds);
    });
  }
  return {
    screen,
    container,
    render,
    publish,
    mount,
    text,
    button,
    checkbox,
    checked,
    toggle,
    setVisibility,
    advance,
    [Symbol.asyncDispose]: () => stack.disposeAsync(),
  };
}

describe("cloud environment offline reasons", () => {
  it("tells the user to update a computer whose idle tunnel was removed", async () => {
    await using fixture = await setup();
    const { publish, mount, text } = fixture;

    const base = linkedMachines.get(newMachineId)!;
    const offlineEntry = (offlineReason?: "tunnel_released") => ({
      ...base,
      availability: "offline" as const,
      status: Option.some({
        environmentId: newMachineId,
        endpoint: base.environment.endpoint,
        status: "offline" as const,
        checkedAt: "2026-09-15T00:00:00Z",
        error: "Managed endpoint health request failed.",
        ...(offlineReason ? { offlineReason } : {}),
      }),
    });

    discovery.listEnvironments.mockResolvedValue(new Map([[newMachineId, offlineEntry()]]));
    await mount();
    expect(text()).toContain("Connections · Not added · Relay offline");

    await act(async () => {
      publish({
        environments: new Map([[newMachineId, offlineEntry("tunnel_released")]]),
        refreshing: false,
        offline: false,
        listed: true,
        error: Option.none(),
      });
    });
    expect(text()).toContain("Offline for a while, so its Connections tunnel was removed.");
  });
});

describe("cloud onboarding discovery", () => {
  it("signals that the section can expand after initial discovery settles", async () => {
    await using fixture = await setup();
    const { render, button } = fixture;

    let finishDiscovery!: (environments: DiscoveredEnvironments) => void;
    discovery.listEnvironments.mockReturnValue(
      new Promise((resolve) => {
        finishDiscovery = resolve;
      }),
    );
    const onDiscoveryReady = vi.fn();
    await render(
      <CloudEnvironmentConnectRows
        primaryEnvironmentId={null}
        savedEnvironments={[]}
        onDiscoveryReady={onDiscoveryReady}
      />,
    );
    expect(onDiscoveryReady).not.toHaveBeenCalled();
    await act(async () => {
      finishDiscovery(linkedMachines);
    });
    expect(onDiscoveryReady).toHaveBeenCalledTimes(1);
    expect(button()?.textContent).toBe("Add");
  });

  it("keeps incompatible discoveries unselected until the user enables a compatible server", async () => {
    await using fixture = await setup();
    const { render, publish, text, checkbox, checked, toggle } = fixture;

    const base = linkedMachines.get(newMachineId)!;
    const entry = (protocolVersion: number) => ({
      ...base,
      status: Option.some({
        environmentId: newMachineId,
        endpoint: base.environment.endpoint,
        status: "online" as const,
        checkedAt: "2026-09-15T00:00:00Z",
        descriptor: {
          environmentId: newMachineId,
          label: base.environment.label,
          platform: { os: "linux" as const, arch: "x64" as const },
          serverVersion: "1.0.0",
          orchestrationProtocolVersion: protocolVersion,
          capabilities: { repositoryIdentity: true },
        },
      }),
    });
    discovery.listEnvironments.mockResolvedValue(
      new Map([[newMachineId, entry(ORCHESTRATION_PROTOCOL_VERSION + 1)]]),
    );
    const onSelectionChange = vi.fn();
    function Setup() {
      const [selectedIds, setSelectedIds] = useState<ReadonlySet<EnvironmentId>>(
        new Set([newMachineId]),
      );
      return (
        <CloudEnvironmentConnectRows
          primaryEnvironmentId={null}
          savedEnvironments={[]}
          showSavedEnvironments
          selection={{
            selectedIds,
            onChange: (id, checked) => {
              onSelectionChange(id, checked);
              setSelectedIds((current) => {
                const next = new Set(current);
                if (checked) next.add(id);
                else next.delete(id);
                return next;
              });
            },
          }}
        />
      );
    }
    await render(<Setup />);
    expect(discovery.register).not.toHaveBeenCalled();
    expect(onSelectionChange).not.toHaveBeenCalled();
    expect(checked()).toBe(false);
    expect(checkbox().hasAttribute("data-disabled")).toBe(true);
    expect(text()).toContain("Client not supported");
    expect(text()).toContain("Update your app");
    await toggle();
    expect(discovery.register).not.toHaveBeenCalled();
    await act(async () =>
      publish({
        ...discovery.state!,
        environments: new Map([[newMachineId, entry(ORCHESTRATION_PROTOCOL_VERSION)]]),
      }),
    );
    expect(discovery.register).not.toHaveBeenCalled();
    expect(checked()).toBe(true);
    expect(checkbox().hasAttribute("data-disabled")).toBe(false);
    await toggle();
    expect(checked()).toBe(false);
    await toggle();
    expect(discovery.register).toHaveBeenCalledTimes(1);
  });

  it("connects a discovered computer when selected without overwriting deselection", async () => {
    await using fixture = await setup();
    const { render, publish, checked, toggle } = fixture;

    discovery.listEnvironments.mockResolvedValue(linkedMachines);
    function Setup() {
      const [selectedIds, setSelectedIds] = useState<ReadonlySet<EnvironmentId>>(new Set());
      return (
        <CloudEnvironmentConnectRows
          primaryEnvironmentId={null}
          savedEnvironments={[]}
          showSavedEnvironments
          selection={{
            selectedIds,
            onChange: (id, checked) =>
              setSelectedIds((current) => {
                const next = new Set(current);
                if (checked) next.add(id);
                else next.delete(id);
                return next;
              }),
          }}
        />
      );
    }
    await render(<Setup />);

    expect(discovery.register).not.toHaveBeenCalled();
    expect(checked()).toBe(false);
    await toggle();
    expect(discovery.register).toHaveBeenCalledTimes(1);
    expect(checked()).toBe(true);
    await toggle();
    await act(async () => {
      publish({ ...discovery.state!, environments: new Map(linkedMachines) });
    });
    expect(checked()).toBe(false);
    expect(discovery.register).toHaveBeenCalledTimes(1);
  });

  it("shows a newly linked computer without remounting and stops polling once found", async () => {
    await using fixture = await setup();
    const { mount, text, button, advance } = fixture;

    discovery.listEnvironments
      .mockResolvedValueOnce(new Map())
      .mockResolvedValueOnce(linkedMachines);
    await mount();
    expect(text()).toBe("Waiting for your computer to connect.");

    await advance(5_000);

    expect(text()).toContain("Work laptop");
    expect(button()?.textContent).toBe("Add");
    await advance(30_000);
    expect(discovery.listEnvironments).toHaveBeenCalledTimes(2);
  });

  it("keeps a discovered computer visible when it is added to the browser", async () => {
    await using fixture = await setup();
    const { render, mount, text, button } = fixture;

    discovery.listEnvironments.mockResolvedValue(linkedMachines);
    await mount();
    expect(button()?.textContent).toBe("Add");
    await render(
      <CloudEnvironmentConnectRows
        primaryEnvironmentId={null}
        savedEnvironments={[
          {
            environmentId: newMachineId,
            entry: {
              target: new RelayConnectionTarget({
                environmentId: newMachineId,
                label: "Work laptop",
              }),
            },
            connection: { phase: "connected", error: null, traceId: null },
            relayManaged: true,
          },
        ]}
        showSavedEnvironments
        refreshWhileEmpty
      />,
    );
    expect(text()).toContain("Work laptop");
    expect(button()?.textContent).toBe("Connected");
  });

  it("waits while hidden and refreshes immediately when visible again", async () => {
    await using fixture = await setup();
    const { mount, setVisibility, advance } = fixture;

    setVisibility("hidden");
    await mount();
    await advance(30_000);
    expect(discovery.listEnvironments).not.toHaveBeenCalled();

    await act(async () => setVisibility("visible"));
    expect(discovery.listEnvironments).toHaveBeenCalledTimes(1);

    setVisibility("hidden");
    window.dispatchEvent(new Event("focus"));
    await advance(30_000);
    expect(discovery.listEnvironments).toHaveBeenCalledTimes(1);
  });

  it("does not overlap a slow refresh or restart polling after unmount", async () => {
    await using fixture = await setup();
    const { screen, mount, text, advance } = fixture;

    let resolveRefresh!: (environments: DiscoveredEnvironments) => void;
    const pending = new Promise<DiscoveredEnvironments>((resolve) => {
      resolveRefresh = resolve;
    });
    discovery.listEnvironments.mockResolvedValueOnce(new Map()).mockReturnValueOnce(pending);
    await mount();
    await advance(5_000);
    expect(text()).toBe("Waiting for your computer to connect.");

    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    await advance(30_000);
    expect(discovery.listEnvironments).toHaveBeenCalledTimes(2);

    await act(async () => screen.unmount());
    await act(async () => resolveRefresh(new Map()));
    await advance(30_000);
    expect(discovery.listEnvironments).toHaveBeenCalledTimes(2);
  });

  it("pauses while offline and resumes when discovery is online", async () => {
    await using fixture = await setup();
    const { publish, mount, advance } = fixture;

    await mount();
    await act(async () => publish({ ...discovery.state!, offline: true }));
    await advance(30_000);
    expect(discovery.listEnvironments).toHaveBeenCalledTimes(1);

    await act(async () => publish({ ...discovery.state!, offline: false }));
    await advance(5_000);
    expect(discovery.listEnvironments).toHaveBeenCalledTimes(2);
  });

  it("does not add polling to other cloud lists", async () => {
    await using fixture = await setup();
    const { mount, advance } = fixture;

    await mount(false);
    await advance(30_000);
    expect(discovery.listEnvironments).toHaveBeenCalledTimes(1);
  });
});

// Retained upstream UI cases opt into providers and connections disabled in Elysia.
vi.mock("@elysiatools/contracts/forkPolicy", async (original) => ({
  ...(await original<typeof import("@elysiatools/contracts/forkPolicy")>()),
  SINGLE_PROVIDER_UI: false,
  isEnabledProviderDriver: () => true,
  CONNECTIONS_ENABLED: true,
  EXTERNAL_USAGE_SOURCES_ENABLED: true,
}));
