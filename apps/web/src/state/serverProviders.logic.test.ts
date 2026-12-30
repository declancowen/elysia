import type { ServerProvider } from "@elysiatools/contracts/server";
import { describe, expect, it } from "vite-plus/test";

import { reuseProvidersIgnoringCheckedAt } from "./serverProviders.logic";

const models = [{ slug: "opus", name: "Opus" }];
const provider = (instanceId: string, checkedAt: string, status = "ready") =>
  ({
    instanceId,
    status,
    checkedAt,
    models,
    versionAdvisory: { status: "current", checkedAt },
  }) as unknown as ServerProvider;

describe("reuseProvidersIgnoringCheckedAt", () => {
  it("takes the new list when providers are added or reordered", () => {
    const previous = [provider("claude", "a"), provider("codex", "a")];
    const reordered = [provider("codex", "b"), provider("claude", "b")];
    const merged = reuseProvidersIgnoringCheckedAt(previous, reordered);
    expect(merged.map((entry) => entry.instanceId)).toEqual(["codex", "claude"]);
    expect(merged[0]).toBe(previous[1]);
    const added = reuseProvidersIgnoringCheckedAt(previous, [...previous, provider("cursor", "b")]);
    expect(added).toHaveLength(3);
    const native = provider("claude", "a");
    const runtime = { ...native, updateTarget: "runtime" as const };
    const targets = [native, runtime];
    expect(
      reuseProvidersIgnoringCheckedAt(
        targets,
        targets.map((target) => ({ ...target, checkedAt: "b" })),
        (target) =>
          JSON.stringify([
            target.instanceId,
            "updateTarget" in target ? target.updateTarget : undefined,
          ]),
      ),
    ).toBe(targets);
  });
});
