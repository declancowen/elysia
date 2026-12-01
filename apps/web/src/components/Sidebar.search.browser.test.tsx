import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@elysiatools/contracts/settings";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { AppRoot } from "~/AppRoot";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import * as primaryAuth from "~/environments/primary/auth";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { render } from "../../test/render";

vi.mock("~/environments/primary/auth", { spy: true });
vi.mock("~/components/ThreadRouteView", () => ({ ThreadRouteView: () => null }));

vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

it("keeps the search query and results after opening a result", async () => {
  const first = threadWithHistory("search-first", 1);
  const second = threadWithHistory("search-second", 1);
  using _environment = installFakeEnvironment([first, second]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  using _auth = vi
    .spyOn(primaryAuth, "resolveInitialServerAuthGateState")
    .mockResolvedValue({ status: "authenticated" });
  await page.viewport(1400, 900);
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${second.id}`] }),
  );
  console.info("[Sidebar.search phase] loading route");
  await router.load();
  console.info("[Sidebar.search phase] route loaded", router.state.location.pathname);
  // AppRoot owns the application router.
  await using screen = await render(<AppRoot router={router} />, { router: false });
  console.info("[Sidebar.search phase] app rendered");
  await userEvent.click(screen.getByRole("button", { name: "Search threads", exact: true }));
  const search = page.getByRole("combobox", { name: "Search threads" });
  const results = screen.getByRole("listbox", { name: "Thread search results" });
  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/${second.id}`);
  });
  await userEvent.fill(search, "search-");
  console.info("[Sidebar.search phase] search entered");
  await expect.element(results.getByRole("option")).toHaveLength(2);
  console.info("[Sidebar.search phase] both results visible");

  await results.getByRole("option", { name: new RegExp(first.title) }).click();
  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/${first.id}`);
  });
  console.info("[Sidebar.search phase] selected result route reached");
  await expect.element(search).not.toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Search threads", exact: true }));
  await expect.element(search).toHaveValue("search-");
  await expect.element(results.getByRole("option")).toHaveLength(2);
  console.info("[Sidebar.search phase] reopened search assertions complete");
});
