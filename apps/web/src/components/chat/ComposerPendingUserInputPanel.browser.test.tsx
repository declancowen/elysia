import {
  togglePendingUserInputOptionSelection,
  type PendingUserInputDraftAnswer,
} from "@elysiatools/client-runtime/state/pending-user-input";
import { EnvironmentId, RuntimeRequestId, ThreadId } from "@elysiatools/contracts/baseSchemas";
import { useState, type ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { act, fakeTimers, render } from "../../../test/render";
import type { PendingUserInput } from "../../session-logic";
import type { ChatComposerHandle } from "./ChatComposer";
import { ComposerPendingUserInputPanel } from "./ComposerPendingUserInputPanel";
import { useChatShortcuts } from "./useChatShortcuts";

const threadRef = { environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("thread") };

const prompt: PendingUserInput = {
  requestId: RuntimeRequestId.make("question-shortcuts"),
  createdAt: "2026-10-31T00:00:00.000Z",
  dismissible: false,
  responseCapability: "live",
  questions: [
    {
      id: "question",
      header: "Rollout",
      question: "How should this ship?",
      options: [{ label: "Incremental", description: "One module at a time" }],
      multiSelect: true,
    },
  ],
};

function panel(onToggleOption: (questionId: string, optionValue: string) => boolean) {
  return (
    <ComposerPendingUserInputPanel
      pendingUserInputs={[prompt]}
      cwd={undefined}
      threadRef={threadRef}
      respondingRequestIds={[]}
      answers={{}}
      questionIndex={0}
      onToggleOption={onToggleOption}
      onAdvance={vi.fn()}
      onDismiss={vi.fn()}
    />
  );
}

it.each<{ focus: string; control: ReactNode; toggles: boolean }>([
  { focus: "a page button", control: <button type="button" aria-label="Focused" />, toggles: true },
  {
    focus: "a dialog",
    control: (
      <div role="dialog">
        <button type="button" aria-label="Focused" />
      </div>
    ),
    toggles: false,
  },
])(
  "digit shortcut with focus in $focus toggles an option: $toggles",
  async ({ control, toggles }) => {
    const onToggleOption = vi.fn(() => true);
    await using screen = await render(
      <>
        {control}
        {panel(onToggleOption)}
      </>,
    );
    await expect.element(screen.getByText("Incremental")).toBeVisible();
    screen.getByLabelText("Focused").element().focus();

    await userEvent.keyboard("1");

    expect(onToggleOption.mock.calls).toEqual(toggles ? [["question", "Incremental"]] : []);
  },
);

it("picks an option with Alt+1 from the answer box while keeping bare digits typing", async () => {
  const onToggleOption = vi.fn(() => true);
  await using screen = await render(
    <>
      <button type="button" aria-label="Outside" />
      <div contentEditable data-testid="composer-editor" role="textbox" aria-label="Answer" />
      {panel(onToggleOption)}
    </>,
  );
  const optionButton = screen.getByRole("button", { name: /Incremental/ });
  await expect.element(optionButton.getByText(/^1$/)).toBeVisible();

  screen.getByLabelText("Answer").element().focus();
  await expect.element(optionButton.getByText(/^(?:⌥|Alt\+)1$/)).toBeVisible();

  await userEvent.keyboard("{Alt>}1{/Alt}");
  expect(onToggleOption.mock.calls).toEqual([["question", "Incremental"]]);
  expect(screen.getByLabelText("Answer").element().textContent).toBe("");

  await userEvent.keyboard("{Meta>}1{/Meta}{Alt>}{Shift>}1{/Shift}{/Alt}1");
  expect(onToggleOption.mock.calls).toEqual([["question", "Incremental"]]);
  expect(screen.getByLabelText("Answer").element().textContent).toBe("1");

  screen.getByLabelText("Outside").element().focus();
  await expect.element(optionButton.getByText(/^1$/)).toBeVisible();
});

it.each<{ focus: string; html: string; nested?: boolean; typed: string; toggles: boolean }>([
  {
    focus: "a file editor",
    html: '<div data-focus contenteditable="true"></div>',
    typed: "1",
    toggles: false,
  },
])(
  "digit shortcut with focus in $focus inside a shadow root toggles an option: $toggles",
  async ({ html, nested, typed, toggles }) => {
    const onToggleOption = vi.fn(() => true);
    await using screen = await render(
      <>
        <div data-testid="shadow-host" />
        {panel(onToggleOption)}
      </>,
    );
    await expect.element(screen.getByText("Incremental")).toBeVisible();
    let root = screen.getByTestId("shadow-host").element().attachShadow({ mode: "open" });
    if (nested)
      root = root.appendChild(document.createElement("div")).attachShadow({ mode: "open" });
    root.innerHTML = html;
    const focused = root.querySelector<HTMLElement>("[data-focus]")!;
    focused.focus();

    await userEvent.keyboard("1");

    expect(onToggleOption.mock.calls).toEqual(toggles ? [["question", "Incremental"]] : []);
    expect("value" in focused ? focused.value : focused.textContent).toBe(typed);
  },
);

function PanelWithChatShortcuts({
  composerKeys,
  onToggleOption,
}: {
  composerKeys: string[];
  onToggleOption: (questionId: string, optionValue: string) => boolean;
}) {
  useChatShortcuts({
    enabled: true,
    keybindings: [],
    scriptKeybindings: [],
    getShortcutContext: () => ({
      terminalFocus: false,
      terminalOpen: false,
      previewFocus: false,
      previewOpen: false,
      isWeb: true,
      isDesktop: false,
      modelPickerOpen: false,
    }),
    threadFindActive: false,
    composerRef: {
      current: {
        insertTextAtEnd: (key: string) => {
          composerKeys.push(key);
          return true;
        },
      } as Partial<ChatComposerHandle> as ChatComposerHandle,
    },
    branchToolbarRef: { current: null },
    closeThreadFind: () => {},
    commands: {},
    fallback: () => undefined,
  });
  return (
    <>
      <div tabIndex={0} aria-label="Timeline">
        Timeline
      </div>
      {panel(onToggleOption)}
    </>
  );
}

it("lets active option digits answer the question before type-to-focus types into the composer", async () => {
  const composerKeys: string[] = [];
  const onToggleOption = vi.fn(() => true);
  await using screen = await render(
    <PanelWithChatShortcuts composerKeys={composerKeys} onToggleOption={onToggleOption} />,
  );
  await expect.element(screen.getByText("Incremental")).toBeVisible();

  await userEvent.click(screen.getByLabelText("Timeline"));
  await userEvent.keyboard("12a");

  expect(onToggleOption.mock.calls).toEqual([["question", "Incremental"]]);
  expect(composerKeys).toEqual(["2", "a"]);

  await userEvent.click(screen.getByTitle("Hide the question and its options"));
  await userEvent.click(screen.getByLabelText("Timeline"));
  await userEvent.keyboard("1");

  expect(onToggleOption.mock.calls).toEqual([["question", "Incremental"]]);
  expect(composerKeys).toEqual(["2", "a", "1"]);
});

it("shows the next question from the top after the previous one was scrolled", async () => {
  const tallQuestion = (index: number) => ({
    id: `tall-${index}`,
    header: `Topic ${index + 1}`,
    question: `Question ${index + 1} text`,
    options: Array.from({ length: 12 }, (_, option) => ({
      label: `Option ${index + 1}.${option + 1}`,
      description: "A description long enough to make the card taller than its scroll area.",
    })),
    multiSelect: false,
  });
  const tallPrompt: PendingUserInput = { ...prompt, questions: [tallQuestion(0), tallQuestion(1)] };
  const tallPanel = (questionIndex: number) => (
    <div style={{ height: 400 }}>
      <ComposerPendingUserInputPanel
        pendingUserInputs={[tallPrompt]}
        cwd={undefined}
        threadRef={threadRef}
        respondingRequestIds={[]}
        answers={{}}
        questionIndex={questionIndex}
        onToggleOption={vi.fn(() => true)}
        onAdvance={vi.fn()}
        onDismiss={vi.fn()}
      />
    </div>
  );
  await using screen = await render(tallPanel(0));
  await expect.element(screen.getByText("Question 1 text")).toBeVisible();
  const viewport = document.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]')!;
  expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight);
  viewport.scrollTop = viewport.scrollHeight;
  expect(viewport.scrollTop).toBeGreaterThan(0);

  await screen.rerender(tallPanel(1));
  await expect.element(screen.getByText("Question 2 text")).toBeInTheDocument();

  const current = document.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]')!;
  expect(current.scrollTop).toBe(0);
});

const disclosurePrompt: PendingUserInput = {
  requestId: RuntimeRequestId.make("request-1"),
  responseCapability: "live" as const,
  createdAt: "2026-08-15T00:00:00.000Z",
  questions: [
    {
      id: "question-1",
      header: "Approach",
      question: "Which approach should the migration take?",
      options: [
        { label: "Incremental", description: "Move one module at a time" },
        { label: "Big bang", description: "Move everything in one release" },
      ],
      multiSelect: false,
    },
  ],
  dismissible: true,
};

function disclosurePanel(pendingUserInput: PendingUserInput = disclosurePrompt) {
  return (
    <ComposerPendingUserInputPanel
      pendingUserInputs={[pendingUserInput]}
      cwd="/repo"
      threadRef={threadRef}
      respondingRequestIds={[]}
      answers={{}}
      questionIndex={0}
      onToggleOption={() => true}
      onAdvance={() => {}}
      onDismiss={() => {}}
    />
  );
}

describe("ComposerPendingUserInputPanel disclosure", () => {
  it("renders the header as a disclosure control for the question body", async () => {
    await using screen = await render(disclosurePanel());
    const toggle = screen.container.querySelector<HTMLButtonElement>(
      "button[data-pending-user-input-toggle]",
    );
    expect(toggle).not.toBeNull();
    expect(toggle?.getAttribute("data-pending-user-input-toggle")).toBe("expanded");
    expect(toggle?.getAttribute("aria-expanded")).toBe("true");
    expect(toggle?.getAttribute("type")).toBe("button");
    const controlledId = toggle?.getAttribute("aria-controls");
    expect(controlledId).toBeTruthy();
    expect(screen.container.querySelector(`div[id="${controlledId}"]`)).not.toBeNull();
  });

  it("offers dismiss only for async questions", async () => {
    await using screen = await render(disclosurePanel());
    expect(screen.container.querySelector("[data-pending-user-input-dismiss]")).not.toBeNull();
    await screen.rerender(disclosurePanel({ ...disclosurePrompt, dismissible: false }));
    expect(screen.container.querySelector("[data-pending-user-input-dismiss]")).toBeNull();
  });

  it("starts expanded so the question and its options are visible", async () => {
    await using screen = await render(disclosurePanel());
    for (const text of [
      "Approach",
      "Which approach should the migration take?",
      "Incremental",
      "Big bang",
    ]) {
      await expect.element(screen.getByText(text, { exact: true })).toBeVisible();
    }
  });

  it("links URLs in the question text", async () => {
    const url = "https://accounts.t3.codes/device?user_code=RTJS-TQGS";
    const question = disclosurePrompt.questions[0]!;
    await using screen = await render(
      disclosurePanel({
        ...disclosurePrompt,
        questions: [{ ...question, question: `Authorize BeeBox at ${url} and confirm.` }],
      }),
    );
    expect(screen.getByRole("link", { name: url }).element().getAttribute("href")).toBe(url);
  });
});

const navigationPrompt = {
  requestId: RuntimeRequestId.make("question-navigation"),
  createdAt: "2026-10-09T00:00:00.000Z",
  dismissible: false,
  responseCapability: "live" as const,
  questions: [0, 1, 2].map((index) => ({
    id: `question-${index}`,
    header: `Question ${index + 1}`,
    question: `Choose for question ${index + 1}`,
    options: [{ label: "Incremental", description: "One module at a time" }],
    multiSelect: false,
  })),
};

function NavigationQuestions({ initialIndex = 0 }: { initialIndex?: number }) {
  const [questionIndex, setQuestionIndex] = useState(initialIndex);
  const [answers, setAnswers] = useState<Record<string, PendingUserInputDraftAnswer>>({});
  const advance = () => setQuestionIndex(questionIndex + 1);
  return (
    <>
      <output>{questionIndex}</output>
      <button data-navigation="Next" onClick={advance}>
        Next
      </button>
      <button data-navigation="Previous" onClick={() => setQuestionIndex(questionIndex - 1)}>
        Previous
      </button>
      <ComposerPendingUserInputPanel
        pendingUserInputs={[navigationPrompt]}
        cwd="/repo"
        threadRef={threadRef}
        disabled={false}
        respondingRequestIds={[]}
        answers={answers}
        questionIndex={questionIndex}
        onAdvance={advance}
        onToggleOption={(questionId, value) => {
          const question = navigationPrompt.questions.find((entry) => entry.id === questionId)!;
          setAnswers((existing) => ({
            ...existing,
            [questionId]: togglePendingUserInputOptionSelection(
              question,
              existing[questionId],
              value,
            ),
          }));
          return true;
        }}
        onDismiss={() => {}}
      />
    </>
  );
}

function chooseNavigationOption(screen: Awaited<ReturnType<typeof render>>) {
  return act(() =>
    screen.getByText("Incremental", { exact: true }).element().closest("button")!.click(),
  );
}
function navigateQuestion(screen: Awaited<ReturnType<typeof render>>, label: string) {
  return act(() =>
    screen.container.querySelector<HTMLButtonElement>(`[data-navigation="${label}"]`)!.click(),
  );
}

it("does not skip the next unanswered question after manual advance", async () => {
  await using screen = await render(<NavigationQuestions />);
  using _timers = fakeTimers();
  await chooseNavigationOption(screen);
  await navigateQuestion(screen, "Next");
  expect(screen.container.querySelector("output")?.textContent).toBe("1");
  await act(async () => vi.advanceTimersByTime(200));
  expect(screen.container.querySelector("output")?.textContent).toBe("1");

  await chooseNavigationOption(screen);
  await act(async () => vi.advanceTimersByTime(200));
  expect(screen.container.querySelector("output")?.textContent).toBe("2");
});

it("does not undo previous-question navigation with a stale timer", async () => {
  await using screen = await render(<NavigationQuestions initialIndex={1} />);
  using _timers = fakeTimers();
  await chooseNavigationOption(screen);
  await navigateQuestion(screen, "Previous");
  await act(async () => vi.advanceTimersByTime(200));
  expect(screen.container.querySelector("output")?.textContent).toBe("0");
});

it("still auto-advances once after the answer draft rerenders the same question", async () => {
  await using screen = await render(<NavigationQuestions />);
  using _timers = fakeTimers();
  await chooseNavigationOption(screen);
  await act(async () => vi.advanceTimersByTime(200));
  expect(screen.container.querySelector("output")?.textContent).toBe("1");
  await act(async () => vi.advanceTimersByTime(200));
  expect(screen.container.querySelector("output")?.textContent).toBe("1");
});
