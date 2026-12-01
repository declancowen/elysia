import {
  act as reactAct,
  createElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { GTProvider } from "gt-react";
import { create, type ReactTestRenderer } from "react-test-renderer";

/**
 * Depth-first search over a React element tree produced by calling a component
 * as a plain function (see `reactHookHarness`). Descends through props so
 * render-prop and slot-style children are reachable. Returns the first element
 * the visitor accepts, or null.
 */
export function visitElements(
  node: unknown,
  visitor: (element: ReactElement<Record<string, unknown>>) => boolean,
): ReactElement<Record<string, unknown>> | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = visitElements(child, visitor);
      if (found) return found;
    }
    return null;
  }
  if (!isValidElement<Record<string, unknown>>(node)) return null;
  if (visitor(node)) return node;
  for (const value of Object.values(node.props)) {
    const found = visitElements(value, visitor);
    if (found) return found;
  }
  return null;
}

function act(callback: () => void) {
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  try {
    reactAct(callback);
  } finally {
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
  }
}

// Capture the owner component inside a real hook/provider boundary without mounting its leaves.
export function createElementTreeRenderer<Props extends object>(
  Component: (props: Props) => ReactNode,
) {
  let tree: ReactNode;
  let renderer: ReactTestRenderer | undefined;
  function Capture(props: Props) {
    tree = Component(props);
    return null;
  }
  return {
    render(props: Props) {
      act(() => {
        const view = createElement(
          GTProvider,
          { locale: "en", translations: {} },
          createElement(Capture, props),
        );
        if (renderer) renderer.update(view);
        else renderer = create(view);
      });
      return tree;
    },
    dispose() {
      act(() => renderer?.unmount());
      renderer = undefined;
    },
  };
}

export function elementText(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(elementText).join("");
  return isValidElement<{ children?: unknown }>(node) ? elementText(node.props.children) : "";
}
