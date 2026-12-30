import { act, render } from "../../../test/render";
import { expect, it } from "vite-plus/test";
import { ElysiaProviderPackages } from "./ElysiaProviderPackages";

it("allows either native package to be checked and blocks duplicate checks while pending", async () => {
  let checking = false;
  let checks = 0;
  const props = {
    provider: undefined,
    enabled: true,
    readOnly: false,
    isUpdating: false,
    onRunCliUpdate: undefined,
    onRunRuntimeUpdate: undefined,
    onCheckUpdates: () => {
      checks += 1;
      checking = true;
      void screen.rerender(view());
    },
  };
  const view = () => <ElysiaProviderPackages {...props} isCheckingUpdates={checking} />;
  const button = (label: string) =>
    screen.container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;

  // These package controls do not navigate or consume router context.
  await using screen = await render(view(), { router: false });
  expect(
    button("Check Claude Code for updates").closest("section")?.querySelector("h2")?.textContent,
  ).toBe("Claude Code");
  expect(
    button("Check Elysia CLI for updates").closest("section")?.querySelector("h2")?.textContent,
  ).toBe("Elysia CLI");
  await act(async () => button("Check Claude Code for updates").click());
  expect(checks).toBe(1);
  expect(button("Check Claude Code for updates").disabled).toBe(true);
  expect(button("Check Elysia CLI for updates").disabled).toBe(true);
  await act(async () => button("Check Elysia CLI for updates").click());
  expect(checks).toBe(1);

  checking = false;
  await screen.rerender(view());
  await act(async () => button("Check Elysia CLI for updates").click());
  expect(checks).toBe(2);
});
