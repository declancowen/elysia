import { describe, expect, it } from "vite-plus/test";
import { resolveClerkSignInProps } from "./authRedirect";

describe("resolveClerkSignInProps", () => {
  it("removes a Clerk virtual pathname and callback params while preserving the desktop route", () => {
    expect(
      resolveClerkSignInProps(
        "elysia://app/CLERK-ROUTER/VIRTUAL/sign-up?__clerk_status=complete#/settings/connections",
        true,
      ),
    ).toEqual({
      forceRedirectUrl: "elysia://app/#/settings/connections",
      signUpForceRedirectUrl: "elysia://app/#/settings/connections",
    });
  });
});
