import { expect, it, vi } from "vite-plus/test";

import { remoteCacheUrl } from "./remoteCache.ts";

const fileSystem = vi.hoisted(() => ({ readFileSync: vi.fn() }));
vi.mock("node:fs", () => fileSystem);

it("does not configure an upstream artifact cache or read its credentials", () => {
  expect(remoteCacheUrl("/fixture", {}, "/fixture-home")).toBeUndefined();
  expect(
    remoteCacheUrl(
      "/fixture",
      { VP_REMOTE_CACHE_URL: "https://cache.fixture.test" },
      "/fixture-home",
    ),
  ).toBeUndefined();
  expect(fileSystem.readFileSync).not.toHaveBeenCalled();
});
