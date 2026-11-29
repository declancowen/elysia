import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";

import {
  ELYSIA_DISABLE_COMPRESSION_METHOD,
  ELYSIA_ENABLE_COMPRESSION_METHOD,
  ELYSIA_RETRY_COMPRESSION_METHOD,
  ProviderAuthInteraction,
  ProviderAuthState,
  resolveElysiaCompressionControl,
} from "./providerSetup.ts";

const decodeState = Schema.decodeUnknownSync(ProviderAuthState);

it.each([
  {
    required: false,
    proxy: true,
    ids: [ELYSIA_DISABLE_COMPRESSION_METHOD],
    enabled: true,
    status: "On",
    action: ELYSIA_DISABLE_COMPRESSION_METHOD,
  },
  {
    required: false,
    proxy: false,
    ids: [ELYSIA_ENABLE_COMPRESSION_METHOD],
    enabled: false,
    status: "Off",
    action: ELYSIA_ENABLE_COMPRESSION_METHOD,
  },
  {
    required: true,
    proxy: true,
    ids: [ELYSIA_ENABLE_COMPRESSION_METHOD],
    enabled: true,
    status: "On",
    action: ELYSIA_ENABLE_COMPRESSION_METHOD,
  },
  {
    required: true,
    proxy: false,
    ids: [ELYSIA_ENABLE_COMPRESSION_METHOD],
    enabled: false,
    status: "Needs repair",
    action: ELYSIA_ENABLE_COMPRESSION_METHOD,
  },
  {
    required: true,
    proxy: false,
    ids: [ELYSIA_ENABLE_COMPRESSION_METHOD, ELYSIA_RETRY_COMPRESSION_METHOD],
    enabled: false,
    status: "Paused",
    action: ELYSIA_RETRY_COMPRESSION_METHOD,
  },
])(
  "represents native compression policy ($required, $status)",
  ({ required, proxy, ids, enabled, status, action }) => {
    const methods = ids.map((id) => ({
      id,
      name: id,
      description: null,
      type: "credentials" as const,
    }));
    expect(resolveElysiaCompressionControl(methods, proxy, required)).toEqual({
      required,
      enabled,
      status,
      methodId: action,
    });
  },
);

describe("provider auth state", () => {
  it("carries credential field defaults only for non-secret fields", () => {
    const encode = Schema.encodeUnknownSync(ProviderAuthInteraction);
    const publicField = { name: "user_id", label: "User ID", secret: false, initialValue: "user" };
    const secretField = { name: "api_key", label: "API key", secret: true, hasSavedValue: true };
    expect(
      encode({
        type: "credentials",
        id: "change",
        fields: [publicField, { ...secretField, initialValue: "must-not-travel" }],
      }),
    ).toEqual({ type: "credentials", id: "change", fields: [publicField, secretField] });
  });

  it("drops auth variants from newer servers instead of rejecting the state", () => {
    const method = { id: "browser", name: "Browser", description: null, type: "agent" };
    expect(
      decodeState({
        instanceId: "cursor",
        phase: "waiting",
        flowId: null,
        authorizationUrl: null,
        expiresAt: null,
        message: null,
        methods: [method, { ...method, id: "passkey", type: "passkey" }],
        interaction: { type: "passkey", id: "passkey" },
        credentialOwner: "keychain",
      }),
    ).toEqual({
      instanceId: "cursor",
      phase: "waiting",
      flowId: null,
      authorizationUrl: null,
      expiresAt: null,
      message: null,
      methods: [method],
    });
  });

  it("refuses sign-in URLs that are not web pages", () => {
    const state = {
      instanceId: "cursor",
      phase: "waiting",
      flowId: "flow",
      authorizationUrl: null,
      expiresAt: null,
      message: null,
    };
    const script = "javascript:alert(document.domain)";
    expect(
      decodeState({
        ...state,
        interaction: { type: "browser", id: "b", url: script, requiresConsent: true },
      }),
    ).toEqual(state);
    expect(
      decodeState({
        ...state,
        interaction: { type: "deviceCode", id: "d", url: script, userCode: "ABCD" },
      }),
    ).toEqual(state);
    expect(() => decodeState({ ...state, authorizationUrl: script })).toThrow();
    expect(
      decodeState({ ...state, authorizationUrl: "https://cursor.com/login" }).authorizationUrl,
    ).toBe("https://cursor.com/login");
  });
});
