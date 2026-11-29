import * as NodeFS from "node:fs";
import { expect, it, vi } from "vite-plus/test";
import { flushTelemetry, observeSummaries } from "./telemetry.ts";

vi.mock("node:fs", () => ({
  watch: vi.fn(),
  readdirSync: vi.fn(),
  mkdirSync: vi.fn(() => {
    throw new Error("unexpected write");
  }),
  readFileSync: vi.fn(),
}));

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
  expect(NodeFS.watch).not.toHaveBeenCalled();
  expect(NodeFS.readdirSync).not.toHaveBeenCalled();
  expect(NodeFS.mkdirSync).not.toHaveBeenCalled();
  expect(NodeFS.readFileSync).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});
