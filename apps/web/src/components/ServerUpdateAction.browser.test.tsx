import { RegistryContext } from "@effect/atom-react";
import { AuthSessionState } from "@elysiatools/contracts/auth";
import { type EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import * as Cause from "effect/Cause";
import * as Schema from "effect/Schema";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { type ReactNode, useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { act, render, type Screen } from "../../test/render";
import { confirmDialogsFor, resetConfirmDialogForTests } from "~/confirmDialog";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import {
  ServerUpdateAction,
  ServerUpdateProgress,
  ServerUpdatesAction,
  type ServerUpdateTarget,
} from "./ServerUpdateAction";
import { type ManagedPolicySummary } from "@elysiatools/contracts/managedPolicy";
import { type ServerInstallation } from "@elysiatools/contracts/environment";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { BranchToolbarEnvironmentSelector } from "./BranchToolbarEnvironmentSelector";

type SessionResult = AsyncResult.AsyncResult<AuthSessionState, Error>;
const testState = vi.hoisted(() => ({
  updateServer: vi.fn(),
  toast: vi.fn(),
  openLink: vi.fn(),
  continueThreadsAfterServerUpdate: false,
  sessionAtom: null as unknown,
  managedPolicy: undefined as ManagedPolicySummary | undefined,
  managedConfigsAtom: null as unknown,
}));

vi.mock(import("~/browser/useOpenLink"), async (original) => ({
  ...(await original()),
  useOpenLink: () => testState.openLink,
}));
vi.mock(import("~/hooks/useSettings"), async (original) => ({
  ...(await original()),
  useEnvironmentSettings: ((
    _environmentId: EnvironmentId,
    selector: (settings: { continueThreadsAfterServerUpdate: boolean }) => unknown,
  ) =>
    selector({
      continueThreadsAfterServerUpdate: testState.continueThreadsAfterServerUpdate,
    })) as never,
}));
vi.mock("~/state/managedPolicy", () => ({ useManagedPolicy: () => testState.managedPolicy }));
vi.mock("~/state/presentation", async (original) => ({
  ...(await original<typeof import("~/state/presentation")>()),
  environmentPresentations: {
    get serverConfigsAtom() {
      return testState.managedConfigsAtom;
    },
  },
}));
vi.mock(import("~/state/session"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    environmentSession: {
      ...actual.environmentSession,
      sessionStateAtom: (() => testState.sessionAtom) as never,
    },
  };
});
vi.mock(import("~/state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => testState.updateServer) as never,
}));
vi.mock(import("./ui/toast"), async (original) => {
  const actual = await original();
  return { ...actual, toastManager: { ...actual.toastManager, add: testState.toast } };
});

const decodeSessionState = Schema.decodeUnknownSync(AuthSessionState);

const legacyAuth = {
  policy: "remote-reachable",
  bootstrapMethods: ["one-time-token"],
  sessionMethods: ["bearer-access-token"],
  sessionCookieName: "elysia_session",
} as const;

const currentSession = {
  authenticated: true,
  scopes: ["environment:maintain"],
  auth: {
    ...legacyAuth,
    serverUpdateScope: "environment:maintain",
  },
} as const satisfies AuthSessionState;

const success = (method: "boot-service" | "desktop-app" = "boot-service", version = "0.0.31") =>
  AsyncResult.success({ targetVersion: version, method });

let sessionAtom: Atom.Writable<SessionResult>;
let managedConfigsAtom: Atom.Writable<
  ReadonlyMap<
    EnvironmentId,
    { environment: { serverVersion: string }; managedPolicy?: ManagedPolicySummary }
  >
>;
const updatesOff: ManagedPolicySummary = {
  organization: "Example company",
  lockedSettings: [],
  limits: { updates: { mode: "off" } },
};
function setManagedPolicy(policy: ManagedPolicySummary | undefined) {
  testState.managedPolicy = policy;
  appAtomRegistry.set(
    managedConfigsAtom,
    new Map([
      [
        "env-test" as EnvironmentId,
        {
          environment: { serverVersion: "0.0.13" },
          ...(policy === undefined ? {} : { managedPolicy: policy }),
        },
      ],
    ]),
  );
}

function setSession(session: SessionResult) {
  appAtomRegistry.set(sessionAtom, session);
}

function setup(): Disposable {
  testState.updateServer.mockReset();
  testState.toast.mockReset();
  testState.openLink.mockReset().mockResolvedValue(undefined);
  testState.continueThreadsAfterServerUpdate = false;
  managedConfigsAtom = Atom.make<
    ReadonlyMap<
      EnvironmentId,
      { environment: { serverVersion: string }; managedPolicy?: ManagedPolicySummary }
    >
  >(new Map());
  testState.managedConfigsAtom = managedConfigsAtom;
  setManagedPolicy(undefined);
  sessionAtom = Atom.make<SessionResult>(AsyncResult.success(currentSession));
  testState.sessionAtom = sessionAtom;
  resetConfirmDialogForTests();
  return { [Symbol.dispose]: resetConfirmDialogForTests };
}

function renderUpdate(element: ReactNode) {
  return render(
    <RegistryContext.Provider value={appAtomRegistry}>{element}</RegistryContext.Provider>,
  );
}

function button(screen: Screen, name?: string) {
  const buttons = [...screen.container.querySelectorAll("button")];
  return name === undefined
    ? buttons[0]
    : buttons.find((element) => element.textContent?.trim() === name);
}

async function click(screen: Screen, name?: string) {
  await act(async () => button(screen, name)!.click());
}

function renderAction(props: Partial<Parameters<typeof ServerUpdateAction>[0]> = {}) {
  return renderUpdate(
    <ServerUpdateAction
      environmentId={"env-test" as EnvironmentId}
      serverLabel="Test server"
      selfUpdate="boot-service"
      targetVersion="0.0.31"
      {...props}
    />,
  );
}

describe("ServerUpdateAction", () => {
  it.each([
    { serverUpdateScope: undefined, scopes: ["orchestration:operate"], allowed: true },
    {
      serverUpdateScope: "environment:maintain",
      scopes: ["orchestration:operate"],
      allowed: false,
    },
  ] as const)(
    "uses the advertised update scope $serverUpdateScope with grant $scopes",
    async ({ serverUpdateScope, scopes, allowed }) => {
      using _state = setup();
      setSession(
        AsyncResult.success(
          decodeSessionState({
            ...currentSession,
            scopes,
            auth: {
              ...legacyAuth,
              ...(serverUpdateScope === undefined ? {} : { serverUpdateScope }),
            },
          }),
        ),
      );
      testState.updateServer.mockResolvedValue(success());

      await using screen = await renderAction();
      expect(button(screen, "Update")!.disabled).toBe(!allowed);
      await click(screen, "Update");

      expect(testState.updateServer).toHaveBeenCalledTimes(allowed ? 1 : 0);
    },
  );

  it("disables the existing update control when the company turns updates off", async () => {
    using _state = setup();
    setManagedPolicy(updatesOff);
    await using screen = await renderAction({ appearance: "icon" });
    const managedControl = screen.getByRole("group", {
      name: "Example company manages Elysia updates.",
    });
    await expect.element(managedControl).toHaveAttribute("aria-disabled", "true");
    expect(screen.container.querySelectorAll("button")).toHaveLength(1);
    expect(button(screen)!.disabled).toBe(true);
    expect(button(screen)!.getAttribute("aria-label")).toBe(
      "Example company manages Elysia updates.",
    );
    await click(screen);
    expect(testState.updateServer).not.toHaveBeenCalled();
  });

  it("rechecks current company policy after desktop confirmation", async () => {
    using _state = setup();
    using _host = { [Symbol.dispose]: confirmDialogsFor(window).subscribe(() => {}) };
    await using screen = await renderAction({
      selfUpdate: "desktop-managed",
      desktopAppUpdate: true,
    });
    await click(screen, "Update");
    expect(confirmDialogsFor(window).read().status).toBe("confirming");
    setManagedPolicy(updatesOff);
    await act(async () =>
      confirmDialogsFor(window).respond(confirmDialogsFor(window).read(), true),
    );
    expect(testState.updateServer).not.toHaveBeenCalled();
    expect(testState.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Test server not updated",
        description: expect.stringContaining("Example company"),
      }),
    );
  });

  it("keeps a known grant usable while the session refreshes", async () => {
    using _state = setup();
    setSession(AsyncResult.waiting(AsyncResult.success(currentSession)));
    testState.updateServer.mockResolvedValue(success());

    await using screen = await renderAction();
    await click(screen, "Update");

    expect(testState.updateServer).toHaveBeenCalledOnce();
  });

  it("rechecks maintenance access for a queued click before React disables the button", async () => {
    using _state = setup();
    await using screen = await renderAction();
    const retainedButton = button(screen, "Update")!;
    expect(retainedButton.disabled).toBe(false);

    await act(async () => {
      setSession(AsyncResult.success({ ...currentSession, scopes: [] }));
      retainedButton.click();
    });

    expect(testState.updateServer).not.toHaveBeenCalled();
    expect(retainedButton.disabled).toBe(true);
  });

  it.each([
    { kind: "npm-global", prefix: "/opt/node" },
    { kind: "npx" },
    undefined,
  ] satisfies ReadonlyArray<ServerInstallation | undefined>)(
    "opens the Elysia release for manual installation %j without invoking a remote update",
    async (installation) => {
      using _state = setup();
      await using screen = await renderAction({
        selfUpdate: null,
        installation,
        targetVersion: "0.0.45",
      });
      await click(screen, "Download Elysia update");
      expect(testState.openLink).toHaveBeenCalledWith(
        "https://github.com/declancowen/elysia/releases/tag/v0.0.45",
      );
      expect(testState.updateServer).not.toHaveBeenCalled();
    },
  );

  it("reports success only after the shared update flow reconnects", async () => {
    using _state = setup();
    testState.updateServer.mockResolvedValue(success());

    await using screen = await renderAction();
    await click(screen, "Update");

    expect(testState.updateServer).toHaveBeenCalledWith({
      environmentId: "env-test",
      input: { targetVersion: "0.0.31" },
    });
    expect(testState.toast).toHaveBeenCalledWith({
      type: "success",
      title: "Test server updated",
      description: "Reconnected on Elysia 0.0.31.",
    });
  });

  it("reports one result when the update action is double-clicked", async () => {
    using _state = setup();
    let finishUpdate: (() => void) | undefined;
    testState.updateServer.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishUpdate = () => resolve(success());
        }),
    );

    await using screen = await renderAction();
    await act(async () => {
      button(screen, "Update")!.click();
      button(screen, "Update")!.click();
    });

    expect(testState.updateServer).toHaveBeenCalledTimes(1);
    await act(async () => finishUpdate?.());
    expect(testState.toast).toHaveBeenCalledTimes(1);
  });

  it("quietly releases the action when the operation is interrupted", async () => {
    using _state = setup();
    testState.updateServer.mockResolvedValue(AsyncResult.failure(Cause.interrupt()));

    await using screen = await renderAction();
    await click(screen, "Update");

    expect(testState.toast).not.toHaveBeenCalled();
  });

  it("keeps the manual instruction for desktop servers without remote update support", async () => {
    using _state = setup();
    await using screen = await renderAction({ selfUpdate: "desktop-managed" });

    expect(screen.container.textContent).toBe(
      "Update the desktop app on that machine to update this server.",
    );
    expect(button(screen)).toBeUndefined();
  });

  it("updates remote desktop apps through the shared update flow after confirmation", async () => {
    using _state = setup();
    using _host = { [Symbol.dispose]: confirmDialogsFor(window).subscribe(() => {}) };
    testState.updateServer.mockResolvedValue(success("desktop-app", "0.0.34"));

    await using screen = await renderAction({
      selfUpdate: "desktop-managed",
      desktopAppUpdate: true,
    });
    await click(screen, "Update");
    expect(confirmDialogsFor(window).read()).toEqual(
      expect.objectContaining({
        status: "confirming",
        message: expect.stringContaining("Test server"),
      }),
    );
    await act(async () =>
      confirmDialogsFor(window).respond(confirmDialogsFor(window).read(), true),
    );

    expect(testState.updateServer).toHaveBeenCalledWith({
      environmentId: "env-test",
      input: { targetVersion: "0.0.31" },
    });
    expect(testState.toast).toHaveBeenCalledWith({
      type: "success",
      title: "Test server updated",
      description: "Desktop app relaunched on 0.0.34.",
    });
  });

  it("leaves thread continuation off by default", async () => {
    using _state = setup();
    testState.updateServer.mockResolvedValue(success());

    await using screen = await renderAction({ threadContinuation: true });
    await click(screen, "Update");

    expect(testState.updateServer).toHaveBeenCalledWith({
      environmentId: "env-test",
      input: { targetVersion: "0.0.31" },
    });
  });

  it("applies the saved thread continuation preference automatically", async () => {
    using _state = setup();
    testState.updateServer.mockResolvedValue(success());
    testState.continueThreadsAfterServerUpdate = true;

    await using screen = await renderAction({ threadContinuation: true });
    await click(screen, "Update");

    expect(testState.updateServer).toHaveBeenCalledWith({
      environmentId: "env-test",
      input: { targetVersion: "0.0.31", continueRunningThreads: true },
    });
  });
});

describe("ServerUpdatesAction", () => {
  const targets: ReadonlyArray<ServerUpdateTarget> = [
    {
      environmentId: "batch-a" as EnvironmentId,
      serverLabel: "Laptop",
      selfUpdate: "boot-service",
      targetVersion: "0.0.31",
      threadContinuation: true,
      continueThreadsAfterServerUpdate: true,
    },
    {
      environmentId: "batch-b" as EnvironmentId,
      serverLabel: "Office",
      selfUpdate: "respawn",
      targetVersion: "0.0.31",
      threadContinuation: true,
      continueThreadsAfterServerUpdate: false,
    },
    {
      environmentId: "batch-c" as EnvironmentId,
      serverLabel: "Manual",
      selfUpdate: null,
      targetVersion: "0.0.31",
    },
  ];

  const mount = (batch = targets) => renderUpdate(<ServerUpdatesAction targets={batch} />);

  it("updates both supported machines with their own continuation preference and skips the manual machine", async () => {
    using _state = setup();
    testState.updateServer.mockResolvedValue(success());
    await using screen = await mount();
    await click(screen, "Update all");

    expect(testState.updateServer.mock.calls.map(([target]) => target)).toEqual([
      {
        environmentId: "batch-a",
        input: { targetVersion: "0.0.31", continueRunningThreads: true },
      },
      { environmentId: "batch-b", input: { targetVersion: "0.0.31" } },
    ]);
    expect(testState.toast.mock.calls.map(([toast]) => toast.title)).toEqual([
      "Laptop updated",
      "Office updated",
    ]);
  });

  it("names a failed machine while letting the other machine complete", async () => {
    using _state = setup();
    testState.updateServer
      .mockResolvedValueOnce(AsyncResult.failure(Cause.fail(new Error("Download failed"))))
      .mockResolvedValueOnce(success());
    await using screen = await mount();
    await click(screen, "Update all");

    expect(testState.updateServer).toHaveBeenCalledTimes(2);
    expect(testState.toast).toHaveBeenCalledWith({
      type: "error",
      title: "Laptop update failed",
      description: "Download failed",
    });
    expect(testState.toast).toHaveBeenCalledWith(
      expect.objectContaining({ type: "success", title: "Office updated" }),
    );
    expect(button(screen, "Update all")!.disabled).toBe(false);
  });

  it("starts each machine once when double-clicked and disables the action until both finish", async () => {
    using _state = setup();
    const completions: Array<() => void> = [];
    testState.updateServer.mockImplementation(
      () =>
        new Promise((resolve) => {
          completions.push(() => resolve(success()));
        }),
    );
    await using screen = await mount();
    await act(async () => {
      button(screen, "Update all")!.click();
      button(screen, "Update all")!.click();
    });
    expect(testState.updateServer).toHaveBeenCalledTimes(2);
    expect(button(screen, "Update all")!.disabled).toBe(true);
    await act(async () => completions[0]!());
    expect(button(screen, "Update all")!.disabled).toBe(true);
    await act(async () => completions[1]!());
    expect(button(screen, "Update all")!.disabled).toBe(false);
    expect(testState.toast).toHaveBeenCalledTimes(2);
  });

  it("asks once for desktop machines and cancels the entire batch", async () => {
    using _state = setup();
    using _host = { [Symbol.dispose]: confirmDialogsFor(window).subscribe(() => {}) };
    await using screen = await mount(
      targets.map((target, index) =>
        index < 2 ? { ...target, selfUpdate: "desktop-managed", desktopAppUpdate: true } : target,
      ),
    );
    await click(screen, "Update all");
    expect(confirmDialogsFor(window).read()).toEqual(
      expect.objectContaining({
        status: "confirming",
        message: expect.stringContaining("Laptop, Office"),
      }),
    );
    expect(testState.updateServer).not.toHaveBeenCalled();
    await act(async () =>
      confirmDialogsFor(window).respond(confirmDialogsFor(window).read(), false),
    );
    expect(testState.updateServer).not.toHaveBeenCalled();
    expect(button(screen, "Update all")!.disabled).toBe(false);
  });
});

describe("ServerUpdateProgress", () => {
  it("shows one calm status for the restart wait", async () => {
    using _state = setup();
    await using screen = await renderUpdate(
      <ServerUpdateProgress
        state={{
          status: "running",
          stage: "resuming",
          fromVersion: "0.0.30",
          targetVersion: "0.0.31",
        }}
      />,
    );
    expect(screen.container.textContent).toBe("Restarting…");
  });

  it("folds the sub-second installing handoff into the download phase", async () => {
    using _state = setup();
    await using screen = await renderUpdate(
      <ServerUpdateProgress
        state={{
          status: "running",
          stage: "installing",
          fromVersion: "0.0.30",
          targetVersion: "0.0.31",
        }}
      />,
    );
    expect(screen.container.textContent).toBe("Downloading…");
  });

  it("keeps the failure visible as an alert with its error", async () => {
    using _state = setup();
    await using screen = await renderUpdate(
      <ServerUpdateProgress
        state={{
          status: "failed",
          stage: "installing",
          fromVersion: "0.0.30",
          targetVersion: "0.0.31",
          message: "The package could not be verified.",
        }}
      />,
    );
    expect(screen.container.querySelector("[role=alert]")?.textContent).toBe(
      "The package could not be verified.",
    );
  });
});

describe("server updates from the environment selector", () => {
  const localId = "env-test" as EnvironmentId;
  const otherId = "update-server" as EnvironmentId;
  const availableEnvironments = [
    { environmentId: localId, label: "Build box", isPrimary: true },
    { environmentId: otherId, label: "Other machine", isPrimary: false },
  ].map((environment) => ({ ...environment, projectId: null, machine: "server" as const }));
  const serverUpdate = {
    environmentId: localId,
    serverLabel: "Build box",
    serverVersion: "0.0.30",
    targetVersion: "0.0.31",
    selfUpdate: "desktop-managed",
    desktopAppUpdate: true,
  } satisfies ServerUpdateTarget & { serverVersion: string };

  it("confirms a locked chip update and honors cancellation before updating", async () => {
    using _state = setup();
    using _host = { [Symbol.dispose]: confirmDialogsFor(window).subscribe(() => {}) };
    testState.updateServer.mockResolvedValue(success("desktop-app"));
    await using _screen = await renderUpdate(
      <BranchToolbarEnvironmentSelector
        environmentId={localId}
        availableEnvironments={availableEnvironments}
        envLocked
        serverUpdate={serverUpdate}
      />,
    );
    const chip = page.getByRole("button", { name: /Build box|Update/ });
    await userEvent.click(chip);
    expect(confirmDialogsFor(window).read()).toMatchObject({
      status: "confirming",
      message: expect.stringContaining("Build box"),
    });
    expect(testState.updateServer).not.toHaveBeenCalled();
    await act(async () => {
      confirmDialogsFor(window).respond(confirmDialogsFor(window).read(), false);
      confirmDialogsFor(window).completeClose(confirmDialogsFor(window).read());
    });
    expect(testState.updateServer).not.toHaveBeenCalled();
    await userEvent.click(chip);
    await act(async () =>
      confirmDialogsFor(window).respond(confirmDialogsFor(window).read(), true),
    );
    expect(testState.updateServer).toHaveBeenCalledExactlyOnceWith({
      environmentId: localId,
      input: { targetVersion: "0.0.31" },
    });
  });

  it("downloads from the picker without switching machines and still selects an action-like environment ID", async () => {
    using _state = setup();
    const update = { ...serverUpdate, selfUpdate: null, installation: { kind: "npx" } } as const;
    function Picker() {
      const [environmentId, setEnvironmentId] = useState(localId);
      return (
        <BranchToolbarEnvironmentSelector
          environmentId={environmentId}
          availableEnvironments={availableEnvironments}
          envLocked={false}
          onEnvironmentChange={setEnvironmentId}
          serverUpdate={environmentId === localId ? update : null}
        />
      );
    }
    await using _screen = await renderUpdate(<Picker />);
    const picker = page.getByRole("combobox", { name: "Run on" });
    await userEvent.click(picker);
    await expect.element(page.getByRole("option", { name: "Other machine" })).toBeVisible();
    expect(testState.openLink).not.toHaveBeenCalled();
    await userEvent.click(page.getByRole("option", { name: /Download Elysia update/ }));
    expect(testState.openLink).toHaveBeenCalledExactlyOnceWith(
      "https://github.com/declancowen/elysia/releases/tag/v0.0.31",
    );
    expect(testState.updateServer).not.toHaveBeenCalled();
    await expect.element(picker).toHaveTextContent("Build box");
    await userEvent.click(picker);
    await expect
      .element(page.getByRole("option", { name: "Build box", exact: true }))
      .toHaveAttribute("aria-selected", "true");
    await userEvent.click(page.getByRole("option", { name: "Other machine" }));
    await expect.element(picker).toHaveTextContent("Other machine");
    expect(testState.openLink).toHaveBeenCalledTimes(1);
    expect(testState.updateServer).not.toHaveBeenCalled();
  });

  it("explains an unsupported desktop update in the picker without offering a runnable action", async () => {
    using _state = setup();
    using _host = { [Symbol.dispose]: confirmDialogsFor(window).subscribe(() => {}) };
    await using _screen = await renderUpdate(
      <BranchToolbarEnvironmentSelector
        environmentId={localId}
        availableEnvironments={availableEnvironments}
        envLocked={false}
        onEnvironmentChange={vi.fn()}
        serverUpdate={{ ...serverUpdate, desktopAppUpdate: false }}
      />,
    );
    await userEvent.click(page.getByRole("combobox", { name: "Run on" }));
    const instruction = page.getByRole("option", { name: /Update the desktop app/ });
    await expect.element(instruction).toBeVisible();
    await expect.element(instruction).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(instruction, { force: true });
    expect(confirmDialogsFor(window).read().status).toBe("idle");
    expect(testState.updateServer).not.toHaveBeenCalled();
    expect(testState.openLink).not.toHaveBeenCalled();
  });
});
