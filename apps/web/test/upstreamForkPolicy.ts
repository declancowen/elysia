import { vi } from "vite-plus/test";

// Dormant upstream UI suites opt in; Elysia policy suites keep the real production guards.
vi.mock("../../../packages/contracts/src/forkPolicy.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@elysiatools/contracts")>()),
  SINGLE_PROVIDER_UI: false,
  isEnabledProviderDriver: () => true,
  CONNECTIONS_ENABLED: true,
  EXTERNAL_USAGE_SOURCES_ENABLED: true,
}));
