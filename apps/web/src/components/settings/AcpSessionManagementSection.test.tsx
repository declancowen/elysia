import { GTProvider } from "gt-react";
import { create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { act } from "../../../test/act";
import { EnvironmentId, ProjectId, ThreadId } from "@elysiatools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@elysiatools/contracts/providerInstance";
import { type ServerProvider } from "@elysiatools/contracts/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { elementText } from "../../test/reactElementTree";
import { AcpSessionManagementSection } from "./AcpSessionManagementSection";

const atoms = vi.hoisted(() => ({
  list: Symbol("list-acp-sessions"),
  import: Symbol("import-acp-session"),
  delete: Symbol("delete-acp-session"),
  listProviders: Symbol("list-acp-providers"),
  setProvider: Symbol("set-acp-provider"),
  disableProvider: Symbol("disable-acp-provider"),
  logout: Symbol("logout-acp"),
}));

const commands = vi.hoisted(() => ({
  list: vi.fn(),
  import: vi.fn(),
  delete: vi.fn(),
  listProviders: vi.fn(),
  setProvider: vi.fn(),
  disableProvider: vi.fn(),
  logout: vi.fn(),
}));

const grants = vi.hoisted(() => ({ scopes: new Set<string>() }));
vi.mock("~/state/session", async (original) => ({
  ...(await original<typeof import("~/state/session")>()),
  useEnvironmentScope: (_id: unknown, scope: string) => grants.scopes.has(scope),
  readEnvironmentScope: (_id: unknown, scope: string) => grants.scopes.has(scope),
}));
const dialogs = vi.hoisted(() => ({ confirm: vi.fn() }));

vi.mock("../../state/server", async (original) => {
  const actual = await original<typeof import("../../state/server")>();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      listAcpRegistrySessions: atoms.list,
      importAcpRegistrySession: atoms.import,
      deleteAcpRegistrySession: atoms.delete,
      listAcpRegistryProviders: atoms.listProviders,
      setAcpRegistryProvider: atoms.setProvider,
      disableAcpRegistryProvider: atoms.disableProvider,
      logoutAcpRegistry: atoms.logout,
    },
  };
});

vi.mock("../../state/use-atom-command", () => ({
  useAtomCommand: (atom: symbol) => {
    if (atom === atoms.list) return commands.list;
    if (atom === atoms.import) return commands.import;
    if (atom === atoms.delete) return commands.delete;
    if (atom === atoms.listProviders) return commands.listProviders;
    if (atom === atoms.setProvider) return commands.setProvider;
    if (atom === atoms.disableProvider) return commands.disableProvider;
    return commands.logout;
  },
}));

vi.mock("../../localApi", () => ({
  ensureLocalApi: () => ({ dialogs }),
}));

const environmentId = EnvironmentId.make("remote-device");
const instanceId = ProviderInstanceId.make("acpRegistry_antigravity");
const projectId = ProjectId.make("project-antigravity");
const session = {
  sessionId: "native-session-1",
  cwd: "/workspace/antigravity",
  additionalDirectories: [],
  title: "Native Antigravity session",
  updatedAt: "2026-08-23T00:00:00Z",
  importedThreadId: null,
} as const;
const provider = {
  instanceId,
  driver: ProviderDriverKind.make("acpRegistry"),
  enabled: true,
  installed: true,
  version: "1.0.0",
  status: "ready",
  auth: { status: "authenticated", canLogout: true },
  nativeSessions: { canList: true, canLoad: true, canResume: true, canDelete: true },
  configurableProviders: true,
  checkedAt: "2026-08-23T00:00:00.000Z",
  models: [],
  slashCommands: [],
  skills: [],
} satisfies ServerProvider;

let renderer: ReactTestRenderer | undefined;

async function render(readOnly = false): Promise<ReactTestInstance> {
  await act(() => {
    const view = (
      <GTProvider locale="en" translations={{}}>
        <AcpSessionManagementSection
          environmentId={environmentId}
          instanceId={instanceId}
          provider={provider}
          projects={[{ id: projectId, title: "Antigravity", workspaceRoot: session.cwd }]}
          readOnly={readOnly}
        />
      </GTProvider>
    );
    if (renderer) renderer.update(view);
    else renderer = create(view);
  });
  return renderer!.root;
}

function findByLabel(tree: ReactTestInstance, label: string): ReactTestInstance {
  const found = tree.findAll((element) => elementText(element.props.children) === label)[0];
  expect(found).toBeDefined();
  return found!;
}

function findByAriaLabel(tree: ReactTestInstance, label: string): ReactTestInstance {
  const found = tree.findAll((element) => element.props["aria-label"] === label)[0];
  expect(found).toBeDefined();
  return found!;
}

async function flushPromises(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  grants.scopes = new Set(["orchestration:read", "orchestration:operate", "providers:manage"]);
  commands.list.mockReset().mockResolvedValue({
    _tag: "Success",
    value: {
      sessions: [session],
      nextCursor: null,
      canLoad: true,
      canResume: true,
      canDelete: true,
    },
  });
  commands.import.mockReset().mockResolvedValue({
    _tag: "Success",
    value: { threadId: ThreadId.make("thread-imported"), imported: true },
  });
  commands.delete.mockReset().mockResolvedValue({
    _tag: "Success",
    value: { deleted: true },
  });
  commands.listProviders.mockReset().mockResolvedValue({
    _tag: "Success",
    value: {
      providers: [
        {
          providerId: "google",
          supported: ["openai"],
          required: false,
          current: { apiType: "openai", baseUrl: "https://api.example.test/v1" },
        },
      ],
    },
  });
  commands.setProvider.mockReset().mockResolvedValue({
    _tag: "Success",
    value: { configured: true },
  });
  commands.disableProvider.mockReset().mockResolvedValue({
    _tag: "Success",
    value: { disabled: true },
  });
  commands.logout.mockReset().mockResolvedValue({
    _tag: "Success",
    value: { loggedOut: true },
  });
  dialogs.confirm.mockReset().mockResolvedValue(true);
});

afterEach(async () => {
  await act(() => renderer?.unmount());
  renderer = undefined;
});

describe("AcpSessionManagementSection", () => {
  it("lists and imports native sessions through the owning environment", async () => {
    const initial = await render();
    (findByLabel(initial, "List sessions").props.onClick as (() => void) | undefined)?.();
    await flushPromises();

    expect(commands.list).toHaveBeenCalledWith({
      environmentId,
      input: { instanceId, projectId },
    });

    const listed = await render();
    (findByLabel(listed, "Import").props.onClick as (() => void) | undefined)?.();
    await flushPromises();

    expect(commands.import).toHaveBeenCalledWith({
      environmentId,
      input: {
        instanceId,
        projectId,
        sessionId: session.sessionId,
        title: session.title,
        updatedAt: session.updatedAt,
      },
    });
    expect(findByLabel(await render(), "Imported")).not.toBeNull();
  });

  it("logs out the provider instance through the owning environment", async () => {
    const tree = await render();
    (findByLabel(tree, "Log out").props.onClick as (() => void) | undefined)?.();
    await flushPromises();

    expect(commands.logout).toHaveBeenCalledWith({
      environmentId,
      input: { instanceId },
    });
  });

  it("deletes unimported native sessions after destructive confirmation", async () => {
    (findByLabel(await render(), "List sessions").props.onClick as (() => void) | undefined)?.();
    await flushPromises();
    (findByLabel(await render(), "Delete").props.onClick as (() => void) | undefined)?.();
    await flushPromises();

    expect(dialogs.confirm).toHaveBeenCalledOnce();
    expect(commands.delete).toHaveBeenCalledWith({
      environmentId,
      input: { instanceId, projectId, sessionId: session.sessionId },
    });
  });

  it("locks the project picker while a project-scoped request is pending", async () => {
    let resolveProviders!: (result: {
      readonly _tag: "Success";
      readonly value: { readonly providers: [] };
    }) => void;
    commands.listProviders.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveProviders = resolve;
      }),
    );
    (findByLabel(await render(), "List providers").props.onClick as (() => void) | undefined)?.();

    const projectSelect = (await render()).findAll(
      (element) =>
        element.props.value === projectId && typeof element.props.onValueChange === "function",
    )[0];
    expect(projectSelect?.props.disabled).toBe(true);
    resolveProviders({ _tag: "Success", value: { providers: [] } });
    await flushPromises();
  });

  it("lists, saves, and disables configurable ACP providers", async () => {
    (findByLabel(await render(), "List providers").props.onClick as (() => void) | undefined)?.();
    await flushPromises();

    expect(commands.listProviders).toHaveBeenCalledWith({
      environmentId,
      input: { instanceId, projectId },
    });
    const providers = await render();
    expect(findByAriaLabel(providers, "google protocol").props.size).toBe("sm");
    (findByLabel(providers, "Save").props.onClick as (() => void) | undefined)?.();
    await flushPromises();
    expect(commands.setProvider).toHaveBeenCalledWith({
      environmentId,
      input: {
        instanceId,
        projectId,
        providerId: "google",
        apiType: "openai",
        baseUrl: "https://api.example.test/v1",
      },
    });

    (findByLabel(await render(), "Disable").props.onClick as (() => void) | undefined)?.();
    await flushPromises();
    expect(commands.disableProvider).toHaveBeenCalledWith({
      environmentId,
      input: { instanceId, projectId, providerId: "google" },
    });
  });
});

it("imports with task access even when provider configuration is read-only", async () => {
  grants.scopes.delete("providers:manage");
  (findByLabel(await render(true), "List sessions").props.onClick as () => void)();
  await flushPromises();
  (findByLabel(await render(true), "Import").props.onClick as () => void)();
  await flushPromises();
  expect(commands.import).toHaveBeenCalledOnce();
});

it("does not import with provider management alone", async () => {
  grants.scopes.delete("orchestration:operate");
  (findByLabel(await render(), "List sessions").props.onClick as () => void)();
  await flushPromises();
  (findByLabel(await render(), "Import").props.onClick as () => void)();
  await flushPromises();
  expect(commands.import).not.toHaveBeenCalled();
});

it("rechecks task access after confirming deletion", async () => {
  (findByLabel(await render(), "List sessions").props.onClick as () => void)();
  await flushPromises();
  dialogs.confirm.mockImplementationOnce(async () => {
    grants.scopes.delete("orchestration:operate");
    return true;
  });
  (findByLabel(await render(), "Delete").props.onClick as () => void)();
  await flushPromises();
  expect(commands.delete).not.toHaveBeenCalled();
});
