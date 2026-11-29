import { expect, it, vi } from "vite-plus/test";
import * as NodeFS from "node:fs";

import { remoteCacheUrl } from "./remoteCache.ts";

vi.mock("node:fs", () => ({ readFileSync: vi.fn() }));

it("does not configure an upstream artifact cache or read its credentials", () => {
  expect(remoteCacheUrl("/fixture", {}, "/fixture-home")).toBeUndefined();
  expect(
    remoteCacheUrl(
      "/fixture",
      { VP_REMOTE_CACHE_URL: "https://cache.fixture.test" },
      "/fixture-home",
    ),
  ).toBeUndefined();
  expect(NodeFS.readFileSync).not.toHaveBeenCalled();
});
