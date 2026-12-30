import { vi } from "vite-plus/test";

// Retained upstream suites opt in; Elysia policy suites import the production module.
vi.mock("@elysiatools/contracts/forkPolicy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@elysiatools/contracts/forkPolicy")>()),
  SINGLE_PROVIDER_UI: false,
  CONNECTIONS_ENABLED: true,
  EXTERNAL_USAGE_SOURCES_ENABLED: true,
  UPSTREAM_ANALYTICS_ENABLED: true,
  isEnabledProviderDriver: () => true,
}));

vi.mock("../../../contracts/src/forkPolicy.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../contracts/src/forkPolicy.ts")>()),
  SINGLE_PROVIDER_UI: false,
  CONNECTIONS_ENABLED: true,
  EXTERNAL_USAGE_SOURCES_ENABLED: true,
  UPSTREAM_ANALYTICS_ENABLED: true,
  isEnabledProviderDriver: () => true,
}));
