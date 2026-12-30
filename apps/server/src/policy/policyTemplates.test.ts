import { ProviderDriverKind } from "@elysiatools/contracts/providerInstance";
import { macosProfile } from "./policyTemplates.ts";
import { assert, it } from "@effect/vitest";
import {
  WINDOWS_POLICY_KEY,
  MACOS_MANAGED_PREFERENCES_PATH,
  WINDOWS_POLICY_GROUPS,
  WINDOWS_POLICY_LISTS,
  WINDOWS_POLICY_VALUES,
} from "@elysiatools/shared/managedPolicyFile";

import { windowsAdmx } from "./policyTemplates.ts";

it("gives every registry value the Windows reader accepts a Group Policy control", () => {
  const admx = windowsAdmx();
  assert.equal(WINDOWS_POLICY_KEY, "HKLM\\SOFTWARE\\Policies\\Informa\\Elysia");
  assert.include(admx, 'namespace="Informa.Policies.Elysia"');
  for (const name of Object.keys(WINDOWS_POLICY_VALUES)) {
    assert.include(admx, `valueName="${name}"`);
  }
  for (const key of Object.keys(WINDOWS_POLICY_LISTS)) {
    assert.include(admx, `key="SOFTWARE\\Policies\\Informa\\Elysia\\${key}"`);
  }
  for (const name of Object.keys(WINDOWS_POLICY_GROUPS)) {
    assert.include(admx, `valueName="${name}"`);
  }
});

it("keeps carriage returns in the macOS profile's provider environment strings", () => {
  const profile = macosProfile(
    {
      schemaVersion: 1,
      organization: "Example Corp",
      limits: {
        providers: {
          instances: {
            [ProviderDriverKind.make("claudeAgent")]: {
              locked: true,
              environment: [{ name: "EXAMPLE_PAYLOAD", value: "first\r\nsecond\rthird\n<&>" }],
            },
          },
        },
      },
    },
    { profile: "profile-uuid", payload: "payload-uuid" },
  );
  assert(profile._tag === "Valid");
  const domain = MACOS_MANAGED_PREFERENCES_PATH.split("/")
    .at(-1)!
    .replace(/\.plist$/, "");
  assert.equal(domain, "com.informa.elysia");
  assert.include(profile.profile, `<string>${domain}</string>`);
  assert.include(profile.profile, "<string>first&#13;\nsecond&#13;third\n&lt;&amp;&gt;</string>");
});

// Shipped Group Policy registry keys: renaming or removing one breaks deployed GPOs.
it("keeps shipped Windows Group Policy registry names intact", () => {
  assert.includeMembers(Object.keys(WINDOWS_POLICY_VALUES), [
    "Organization",
    "SupportUrl",
    "Settings",
    "MaxRuntimeMode",
    "Connect",
    "WebhookTasks",
    "Telemetry",
    "BrowserCookieImport",
    "PreviewTunnel",
    "WorktreeLayoutCommands",
    "LinkedEnvironments",
    "ProviderInstances",
    "UpdatesMode",
    "UpdatesFeedUrl",
    "AllowNightly",
  ]);
  assert.includeMembers(Object.keys(WINDOWS_POLICY_LISTS), ["Clients", "AllowedDrivers"]);
  assert.includeMembers(Object.keys(WINDOWS_POLICY_GROUPS), [
    "Clients",
    "AllowedDrivers",
    "Updates",
  ]);
});
