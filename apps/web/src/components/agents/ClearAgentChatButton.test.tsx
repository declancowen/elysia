vi.mock("vite-plus/test/browser", () => ({
  page: { elementLocator: () => ({}) },
  utils: { getElementLocatorSelectors: () => ({}) },
}));
import { render as renderUi, type Screen } from "../../../test/render";
import { act } from "../../../test/act";
import { expect, it, vi } from "vite-plus/test";
import { EnvironmentId, ProjectId, ThreadId } from "@elysiatools/contracts";
import { ClearAgentChatButton } from "./ClearAgentChatButton";

// @vitest-environment jsdom

const state = vi.hoisted(() => ({
  confirm: vi.fn(),
  reset: vi.fn(),
  navigate: vi.fn(),
  clearDraft: vi.fn(),
  retarget: vi.fn(),
  toast: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => state.navigate }));
vi.mock("~/state/use-atom-command", () => ({ useAtomCommand: () => state.reset }));
vi.mock("~/state/projects", () => ({ projectEnvironment: { resetAgent: {} } }));
vi.mock("~/localApi", () => ({ readLocalApi: () => ({ dialogs: { confirm: state.confirm } }) }));
vi.mock("~/composerDraftStore", () => ({
  useComposerDraftStore: { getState: () => ({ clearDraftThread: state.clearDraft }) },
}));
vi.mock("~/conversationTabsStore", () => ({
  useConversationTabsStore: { getState: () => ({ retarget: state.retarget }) },
}));
vi.mock("../ui/toast", () => ({ toastManager: { add: state.toast } }));

let root: Screen;
let host: HTMLDivElement;
const threadRef = { environmentId: EnvironmentId.make("local"), threadId: ThreadId.make("old") };
const target = { projectId: ProjectId.make("alex"), name: "Alex", channel: false, threadRef };
async function setup() {
  const resources = new AsyncDisposableStack();
  resources.defer(async () => {
    vi.unstubAllGlobals();
  });

  vi.clearAllMocks();

  state.confirm.mockResolvedValue(true);
  state.reset.mockResolvedValue({
    _tag: "Success",
    value: { projectId: target.projectId, threadId: ThreadId.make("fresh") },
  });
  state.navigate.mockResolvedValue(undefined);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = resources.use(await renderUi(null, { container: host, router: false, i18n: true }));

  return resources;
}

async function click(channel = false) {
  await act(async () => root.rerender(<ClearAgentChatButton target={{ ...target, channel }} />));
  await act(async () => host.querySelector("button")!.click());
}
it("cancel keeps the conversation and memory intact", async () => {
  await using _fixture = await setup();
  state.confirm.mockResolvedValue(false);
  await click();
  expect(state.confirm).toHaveBeenCalledWith(expect.stringContaining("This cannot be undone"), {
    variant: "destructive",
  });
  expect(state.reset).not.toHaveBeenCalled();
  expect(state.navigate).not.toHaveBeenCalled();
  expect(state.clearDraft).not.toHaveBeenCalled();
  expect(host.querySelector("button")?.disabled).toBe(false);
});
it("confirmed reset replaces the tab and clears the old composer before opening a fresh chat", async () => {
  await using _fixture = await setup();
  await click();
  expect(host.querySelector("button")?.textContent).toContain("Reset agent");
  expect(state.reset).toHaveBeenCalledWith({
    environmentId: threadRef.environmentId,
    input: expect.objectContaining({
      projectId: target.projectId,
      previousThreadId: threadRef.threadId,
    }),
  });
  expect(state.retarget).toHaveBeenCalledWith(
    { kind: "server", threadRef },
    { kind: "server", threadRef: { ...threadRef, threadId: "fresh" } },
  );
  expect(state.clearDraft).toHaveBeenCalledWith(threadRef);
  expect(state.navigate).toHaveBeenCalledWith({
    to: "/$environmentId/$threadId",
    params: { environmentId: "local", threadId: "fresh" },
  });
});
it("explains that clearing a channel preserves member agents' separate memory", async () => {
  await using _fixture = await setup();
  await click(true);
  expect(host.querySelector("button")?.textContent).toContain("Reset channel");
  expect(state.confirm).toHaveBeenCalledWith(
    expect.stringContaining("Member agents keep their separate chats and memories"),
    { variant: "destructive" },
  );
});
it("failed reset stays on the chat and retries the same request safely", async () => {
  await using _fixture = await setup();
  state.reset.mockResolvedValueOnce({ _tag: "Failure" });
  await click();
  expect(state.navigate).not.toHaveBeenCalled();
  expect(state.toast).toHaveBeenCalled();
  const request = state.reset.mock.calls[0]?.[0];
  await act(async () => host.querySelector("button")!.click());
  expect(state.reset.mock.calls[1]?.[0]).toEqual(request);
});

it("clears pending after a rejected confirmation without changing the conversation", async () => {
  await using _fixture = await setup();
  state.confirm.mockRejectedValueOnce(new Error("Dialog unavailable"));
  await click();
  expect(state.reset).not.toHaveBeenCalled();
  expect(state.navigate).not.toHaveBeenCalled();
  expect(state.clearDraft).not.toHaveBeenCalled();
  expect(host.querySelector("button")?.disabled).toBe(false);
  expect(state.toast).toHaveBeenCalledWith({
    type: "error",
    title: "Could not reset agent",
    description: "Dialog unavailable",
  });
  await act(async () => host.querySelector("button")!.click());
  expect(state.reset).toHaveBeenCalledOnce();
});

it("clearing a response side panel keeps the source thread open", async () => {
  await using _fixture = await setup();
  const onCleared = vi.fn();
  await act(async () =>
    root.rerender(<ClearAgentChatButton target={target} onCleared={onCleared} />),
  );
  await act(async () => host.querySelector("button")!.click());
  expect(onCleared).toHaveBeenCalledOnce();
  expect(state.navigate).not.toHaveBeenCalled();
});
