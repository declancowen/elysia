// Import before the server graph so the opt-in policy is registered first.
import "../../../../packages/shared/src/testing/upstreamForkPolicy.ts";
import { vi } from "vite-plus/test";

vi.mock("../provider/builtInDrivers.ts", async (importOriginal) => {
  const { MuseDriver } = await import("@elysiatools/provider-muse/server/driver");
  const { FxDriver } = await import("@elysiatools/provider-fx/server");
  const { CopilotDriver } = await import("@elysiatools/provider-copilot/server");
  const { KiroDriver } = await import("@elysiatools/provider-kiro/server");
  const { AcpRegistryDriver } = await import("@elysiatools/provider-acp-registry/server/driver");
  const [codex, claude, cursor, openCode, antigravity, pi] = await Promise.all([
    import("../provider/Drivers/CodexDriver.ts"),
    import("../provider/Drivers/ClaudeDriver.ts"),
    import("@elysiatools/provider-cursor/server"),
    import("@elysiatools/provider-opencode/server/driver"),
    import("../provider/Drivers/AntigravityDriver.ts"),
    import("@elysiatools/provider-pi/server/driver"),
  ]);
  const builtInDrivers = [
    codex.CodexDriver,
    claude.ClaudeDriver,
    cursor.CursorDriver,
    FxDriver,
    CopilotDriver,
    KiroDriver,
    AcpRegistryDriver,
    openCode.OpenCodeDriver,
    antigravity.AntigravityDriver,
    MuseDriver,
    pi.PiDriver,
  ];
  return {
    ...(await importOriginal<typeof import("../provider/builtInDrivers.ts")>()),
    BUILT_IN_DRIVERS: builtInDrivers,
    BUILT_IN_USAGE_DRIVERS: builtInDrivers,
  };
});
