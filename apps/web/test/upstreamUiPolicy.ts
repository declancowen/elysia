import { vi } from "vite-plus/test";

// Generic UI scenarios keep the shipped privacy policy while exercising upstream providers.
vi.mock("@elysiatools/contracts/forkPolicy", async () => ({
  ...(await vi.importActual<typeof import("@elysiatools/contracts/forkPolicy")>(
    "@elysiatools/contracts/forkPolicy",
  )),
  SINGLE_PROVIDER_UI: false,
  CONNECTIONS_ENABLED: true,
  isEnabledProviderDriver: () => true,
}));
vi.mock("../../../packages/contracts/src/forkPolicy.ts", async () => ({
  ...(await vi.importActual<typeof import("@elysiatools/contracts/forkPolicy")>(
    "@elysiatools/contracts/forkPolicy",
  )),
  SINGLE_PROVIDER_UI: false,
  CONNECTIONS_ENABLED: true,
  isEnabledProviderDriver: () => true,
}));
