import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { manualServerUpdateUrl, resolveVersionMismatch } from "./versionSkew";

const branding = vi.hoisted(() => ({ APP_VERSION: "0.0.34" }));
vi.mock("./branding", () => branding);

const MISMATCH_HINT =
  "Version mismatch. Try syncing the client and server to the same Elysia version.";

describe("versionSkew", () => {
  it("directs manual upgrades to the matching Elysia release", () => {
    expect(manualServerUpdateUrl("0.0.36")).toBe(
      "https://github.com/declancowen/elysia/releases/tag/v0.0.36",
    );
    expect(manualServerUpdateUrl("0.0.36/preview")).toBe(
      "https://github.com/declancowen/elysia/releases/tag/v0.0.36%2Fpreview",
    );
  });
  beforeEach(() => {
    branding.APP_VERSION = "0.0.34";
  });

  it("returns a mismatch when the server is behind the client", () => {
    expect(resolveVersionMismatch("0.0.33")).toEqual({
      clientVersion: "0.0.34",
      serverVersion: "0.0.33",
      hint: MISMATCH_HINT,
    });
  });

  it("does not warn when the server is ahead of the client", () => {
    expect(resolveVersionMismatch("0.0.35")).toBeNull();
    expect(resolveVersionMismatch("9.9.9")).toBeNull();
  });

  it.each(["0.0.34-nightly.20260823.1124"])(
    "warns when nightly server %s is behind a nightly client on the same release",
    (serverVersion) => {
      branding.APP_VERSION = "0.0.34-nightly.20260824.1125";

      expect(resolveVersionMismatch(serverVersion)).toEqual({
        clientVersion: "0.0.34-nightly.20260824.1125",
        serverVersion,
        hint: MISMATCH_HINT,
      });
    },
  );
});
