import { isMacPlatform } from "../lib/utils";
import { fakeTimers, render as renderUi } from "../../test/render";
import { act } from "../../test/act";
import { createRef, Suspense, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import {
  ComposerPromptEditorTiptap,
  type ComposerPromptEditorHandle,
} from "./ComposerPromptEditorTiptap";
vi.mock("vite-plus/test/browser", () => ({
  page: { elementLocator: () => ({}) },
  utils: { getElementLocatorSelectors: () => ({}) },
}));

// @vitest-environment jsdom

beforeEach(() => {
  // JSDOM omits the Range layout methods used by ProseMirror's caret reveal.
  Object.defineProperty(Range.prototype, "getClientRects", {
    configurable: true,
    value: () => [new DOMRect(0, 0, 1, 1)],
  });
  Object.defineProperty(Range.prototype, "getBoundingClientRect", {
    configurable: true,
    value: () => new DOMRect(0, 0, 1, 1),
  });
});
afterEach(() => {
  Reflect.deleteProperty(Range.prototype, "getClientRects");
  Reflect.deleteProperty(Range.prototype, "getBoundingClientRect");
});

it("preserves the controlled draft when a floating composer suspends and remounts", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  await using root = await renderUi(null, { container: container, router: false });
  using _timers = fakeTimers();
  const editorRef = createRef<ComposerPromptEditorHandle>();
  let suspended = false;
  const waiting = new Promise<void>(() => {});
  function Gate() {
    if (suspended) throw waiting;
    return null;
  }
  const render = (value: string) =>
    root.rerender(
      <Suspense fallback={<p>Loading</p>}>
        <ComposerPromptEditorTiptap
          value={value}
          cursor={value.length}
          contextRecords={new Map()}
          skills={[]}
          disabled={false}
          placeholder="Message"
          ariaLabel="Message"
          onChange={() => {}}
          onPaste={() => {}}
          editorRef={editorRef}
        />
        <Gate />
      </Suspense>,
    );
  try {
    await act(async () => {
      render("Task context");
    });
    await act(async () => {
      await vi.runAllTimersAsync();
    });
    expect(container.querySelector('[role="textbox"]')?.textContent).toBe("Task context");
    suspended = true;
    await act(async () => {
      render("Task context");
    });
    expect(container.textContent).toContain("Loading");
    suspended = false;
    await act(async () => {
      render("Updated task context");
    });
    await act(async () => {
      await vi.runAllTimersAsync();
    });
    expect(container.querySelector('[role="textbox"]')?.textContent).toBe("Updated task context");
  } finally {
    await act(async () => root.unmount());
    await act(async () => {
      await vi.runAllTimersAsync();
    });
    container.remove();
  }
});

it("formats a selected word once and arms bold typing at a collapsed cursor", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  await using root = await renderUi(null, { container, router: false });
  using _timers = fakeTimers();
  const onChange = vi.fn();
  try {
    function ControlledComposer() {
      const [draft, setDraft] = useState({ value: "ship it", cursor: 7 });
      return (
        <ComposerPromptEditorTiptap
          value={draft.value}
          cursor={draft.cursor}
          contextRecords={new Map()}
          skills={[]}
          disabled={false}
          richTextEnabled
          editorRef={createRef<ComposerPromptEditorHandle>()}
          placeholder="Message"
          ariaLabel="Message"
          onChange={(value, cursor, ...rest) => {
            onChange(value, cursor, ...rest);
            setDraft({ value, cursor });
          }}
          onPaste={() => {}}
        />
      );
    }
    await root.rerender(<ControlledComposer />);
    await act(async () => {
      await vi.runAllTimersAsync();
    });
    const element = container.querySelector<
      HTMLElement & { editor: import("@tiptap/core").Editor }
    >(".tiptap")!;
    const editor = element.editor;
    const pressBold = () =>
      element.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "b",
          code: "KeyB",
          ctrlKey: !isMacPlatform(navigator.platform),
          metaKey: isMacPlatform(navigator.platform),
          bubbles: true,
          cancelable: true,
        }),
      );
    await act(async () => {
      editor.view.focus();
      editor.commands.setTextSelection(8);
      pressBold();
    });
    expect(editor.state.storedMarks?.some((mark) => mark.type.name === "bold") ?? false).toBe(true);
    await act(async () => {
      editor.commands.setTextSelection({ from: 1, to: 5 });
      pressBold();
    });
    expect(onChange.mock.calls.filter(([value]) => value === "**ship** it")).toHaveLength(1);
    expect(onChange.mock.calls.at(-1)?.[0]).toBe("**ship** it");
  } finally {
    await root.unmount();
    await act(async () => {
      await vi.runAllTimersAsync();
    });
    container.remove();
  }
});
