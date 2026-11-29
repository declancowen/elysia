import { expect, it, vi } from "vite-plus/test";
import { flushTelemetry, observeSummaries } from "./telemetry.ts";

const fileSystem = vi.hoisted(() => ({
  watch: vi.fn(),
  readdirSync: vi.fn(),
  mkdirSync: vi.fn(() => {
    throw new Error("unexpected write");
  }),
  readFileSync: vi.fn(),
}));
vi.mock("node:fs", () => fileSystem);

it("blocks cache reporting before filesystem access even with a configured collector", async () => {
  using fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("unexpected request"));
  const stop = observeSummaries(
    "/fixture",
    "https://collector.invalid",
    { VP_REMOTE_CACHE_URL: "https://user:token@collector.invalid" },
    "/fixture-home",
  );
  stop();
  await flushTelemetry("/fixture-home", {
    VP_REMOTE_CACHE_URL: "https://user:token@collector.invalid",
  });
  expect(fileSystem.watch).not.toHaveBeenCalled();
  expect(fileSystem.readdirSync).not.toHaveBeenCalled();
  expect(fileSystem.mkdirSync).not.toHaveBeenCalled();
  expect(fileSystem.readFileSync).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});
