import "~/index.css";
import { act, render } from "../../../test/render";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { ComposerPrimaryActions } from "./ComposerPrimaryActions";

vi.mock("~/hooks/useSettings", () => ({
  getEnvironmentIdentificationMode: () => "none",
}));
vi.mock("../SidebarStageBackdrop", () => ({
  StageBackdropButtonArt: () => null,
  useSidebarStageBackdropVariant: () => null,
}));

it("opens implementation actions with a mouse while the composer is resting", async () => {
  const onImplementPlanInNewThread = vi.fn();

  await using _screen = await render(
    <ComposerPrimaryActions
      compact={false}
      canOperateThread
      pendingAction={null}
      isRunning={false}
      canInterrupt={false}
      showPlanFollowUpPrompt
      promptHasText={false}
      isSendBusy={false}
      sendDisabledReason={null}
      isConnecting={false}
      isEnvironmentUnavailable={false}
      isPreparingWorktree={false}
      hasSendableContent={false}
      preserveComposerFocusOnPointerDown
      onPreviousPendingQuestion={() => {}}
      onInterrupt={() => {}}
      onImplementPlanInNewThread={onImplementPlanInNewThread}
    />,
  );

  await userEvent.click(page.getByRole("button", { name: "Implementation actions" }));
  const item = page.getByRole("menuitem", { name: "Implement in a new thread" });
  await expect.element(item).toBeVisible();
  await userEvent.click(item);
  expect(onImplementPlanInNewThread).toHaveBeenCalledTimes(1);
});

it("previews Steer only for the modifier that sends the alternate action on macOS", async () => {
  using _platform = (() => {
    const spy = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    return { [Symbol.dispose]: () => spy.mockRestore() };
  })();
  const props = {
    compact: false,
    canOperateThread: true,
    pendingAction: null,
    isRunning: true,
    canInterrupt: true,
    isSendBusy: false,
    sendDisabledReason: null,
    isEnvironmentUnavailable: false,
    isPreparingWorktree: false,
    followUpBehavior: "queue" as const,
    canSteer: true,
    hasSendableContent: true,
    onPreviousPendingQuestion: () => {},
    onInterrupt: () => {},
  };
  await using screen = await render(<ComposerPrimaryActions {...props} />);
  const press = (type: "keydown" | "keyup", key: string) =>
    act(() => {
      window.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true }));
    });
  await expect.element(screen.getByRole("button", { name: "Queue message" })).toBeVisible();

  await press("keydown", "Control");
  // Ctrl+Enter resolves no binding on macOS, so it queues; the button must not promise Steer.
  await expect.element(screen.getByRole("button", { name: "Queue message" })).toBeVisible();
  await press("keyup", "Control");

  await press("keydown", "Meta");
  await expect.element(screen.getByRole("button", { name: "Steer message" })).toBeVisible();
  await press("keyup", "Meta");
});
