import { EnvironmentId } from "@elysiatools/contracts";
import { expect, it, vi } from "vite-plus/test";

import { findAppBarMenuItem } from "../../components/ui/menuActionItems";
import type { WorkspaceEnvironment } from "../../state/workspaceModel";
import { buildHomeListFilterMenuItems, homeListFilterEnvironments } from "./home-list-filter-menu";

function environment(
  environmentId: string,
  environmentLabel: string,
  isEnabled: boolean,
): WorkspaceEnvironment {
  return {
    environmentId: environmentId as EnvironmentId,
    environmentLabel,
    displayUrl: "",
    isRelayManaged: false,
    isPinned: false,
    isEnabled,
    connectionState: isEnabled ? "connected" : "available",
    connectionError: null,
    connectionErrorTraceId: null,
  };
}

it("offers only switched-on environments, sorted by label", () => {
  expect(
    homeListFilterEnvironments([
      environment("env-studio", "Studio", true),
      environment("env-laptop", "Laptop", false),
      environment("env-desk", "Desk", true),
    ]),
  ).toEqual([
    { environmentId: "env-desk", label: "Desk", connectionState: "connected", isPinned: false },
    { environmentId: "env-studio", label: "Studio", connectionState: "connected", isPinned: false },
  ]);
});

it("keeps equally named choices distinct, including selection and reset", () => {
  const first = EnvironmentId.make("first");
  const second = EnvironmentId.make("second");
  const onEnvironmentChange = vi.fn();
  const onProjectChange = vi.fn();
  const menu = buildHomeListFilterMenuItems({
    environments: [
      { environmentId: first, label: "Computer" },
      { environmentId: second, label: "Computer" },
    ],
    projects: [
      { key: "first-project", label: "App" },
      { key: "second-project", label: "App" },
    ],
    selectedEnvironmentId: second,
    selectedProjectKey: "second-project",
    onEnvironmentChange,
    onProjectChange,
  });
  const environment = menu.find((item) => item.id === "environment");
  const project = menu.find((item) => item.id === "project");
  if (!environment || !("items" in environment) || !project || !("items" in project)) {
    throw new Error("Missing filter groups");
  }
  for (const section of [environment, project]) {
    const actions = section.items.filter((item) => "onPress" in item);
    expect(new Set(actions.map((item) => item.id)).size).toBe(actions.length);
    expect(actions.map((item) => item.selected)).toEqual([false, false, true]);
    actions[1]!.onPress();
  }
  expect(onEnvironmentChange).toHaveBeenLastCalledWith(first);
  expect(onProjectChange).toHaveBeenLastCalledWith("first-project");
  for (const section of [environment, project]) {
    const reset = section.items[0];
    if (reset && "onPress" in reset) reset.onPress();
  }
  expect(onEnvironmentChange).toHaveBeenLastCalledWith(null);
  expect(onProjectChange).toHaveBeenLastCalledWith(null);
});

it("filters to an environment whose ID is all instead of resetting on Android", () => {
  const changes: (EnvironmentId | null)[] = [];
  const items = buildHomeListFilterMenuItems({
    environments: [{ environmentId: "all" as EnvironmentId, label: "Alpha" }],
    projects: [],
    selectedEnvironmentId: null,
    selectedProjectKey: null,
    onEnvironmentChange: (environmentId) => changes.push(environmentId),
    onProjectChange: () => {},
  });
  findAppBarMenuItem(items, "environment:all")?.onPress();
  expect(changes).toEqual(["all"]);
});
