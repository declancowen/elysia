import { EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import { type AcpRegistrySearchAgent } from "@elysiatools/contracts/acpRegistry";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { GTProvider } from "gt-react";
import { expect, it, vi } from "vite-plus/test";
import { act } from "../../../test/act";
import { useAcpRegistrySearch } from "./AcpRegistrySearchStep";

const prepare = vi.hoisted(() => vi.fn());
vi.mock("../../state/server", () => ({
  serverEnvironment: { searchAcpRegistry: () => null, prepareAcpRegistryAgent: {} },
}));
vi.mock("../../state/query", () => ({
  useEnvironmentQuery: () => ({ data: null, error: null, isPending: false, refresh: () => {} }),
}));
vi.mock("../../state/session", () => ({
  readEnvironmentScope: () => true,
  useEnvironmentScope: () => true,
}));
vi.mock("../../state/use-atom-command", () => ({ useAtomCommand: () => prepare }));

it("keeps the latest preparation pending when an older attempt completes", async () => {
  const agent: AcpRegistrySearchAgent = {
    id: "gemini",
    name: "Gemini CLI",
    version: "1.0.0",
    description: "Fixture agent",
    authors: [],
    license: "MIT",
    website: null,
    repository: null,
    icon: null,
    distribution: "npx",
    integrity: "registry",
  };
  const first = Promise.withResolvers<unknown>();
  const latest = Promise.withResolvers<unknown>();
  prepare.mockReset().mockReturnValueOnce(first.promise).mockReturnValueOnce(latest.promise);
  let registry!: ReturnType<typeof useAcpRegistrySearch>;
  function Capture({
    environmentId = EnvironmentId.make("fixture"),
    enabled = true,
  }: {
    environmentId?: EnvironmentId;
    enabled?: boolean;
  }) {
    registry = useAcpRegistrySearch(environmentId, enabled);
    return null;
  }
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(
      <GTProvider locale="en" translations={{}}>
        <Capture />
      </GTProvider>,
    );
  });
  const prepared = vi.fn();
  let oldRequest!: Promise<void>;
  let latestRequest!: Promise<void>;
  try {
    await act(async () => {
      oldRequest = registry.prepare(agent, prepared);
      latestRequest = registry.prepare(agent, prepared);
    });
    expect(prepare).toHaveBeenCalledTimes(2);
    await act(async () => {
      first.resolve({
        _tag: "Success",
        value: { agentId: agent.id, version: "1.1.0", distribution: "npx", prepared: true },
      });
      await oldRequest;
    });
    expect(prepared).not.toHaveBeenCalled();
    expect(registry.preparingId).toBe(agent.id);
    await act(async () => {
      latest.resolve({
        _tag: "Success",
        value: { agentId: agent.id, version: "2.0.0", distribution: "npx", prepared: true },
      });
      await latestRequest;
    });
    expect(prepared).toHaveBeenCalledExactlyOnceWith({ ...agent, version: "2.0.0" });
    expect(registry.preparingId).toBeNull();
    const previousEnvironment = Promise.withResolvers<unknown>();
    prepare.mockReturnValueOnce(previousEnvironment.promise);
    let previousRequest!: Promise<void>;
    await act(async () => {
      previousRequest = registry.prepare(agent, prepared);
    });
    await act(async () => {
      renderer.update(
        <GTProvider locale="en" translations={{}}>
          <Capture environmentId={EnvironmentId.make("other")} />
        </GTProvider>,
      );
    });
    expect(registry.preparingId).toBeNull();
    expect(registry.prepareError).toBeNull();
    await act(async () => {
      previousEnvironment.resolve({
        _tag: "Success",
        value: { agentId: agent.id, version: "3.0.0", distribution: "npx", prepared: true },
      });
      await previousRequest;
    });
    expect(prepared).toHaveBeenCalledTimes(1);
    const hidden = Promise.withResolvers<unknown>();
    prepare.mockReturnValueOnce(hidden.promise);
    let hiddenRequest!: Promise<void>;
    await act(async () => {
      hiddenRequest = registry.prepare(agent, prepared);
    });
    expect(registry.preparingId).toBe(agent.id);
    await act(async () => {
      renderer.update(
        <GTProvider locale="en" translations={{}}>
          <Capture environmentId={EnvironmentId.make("other")} enabled={false} />
        </GTProvider>,
      );
    });
    await act(async () => {
      hidden.resolve({
        _tag: "Success",
        value: { agentId: agent.id, version: "4.0.0", distribution: "npx", prepared: true },
      });
      await hiddenRequest;
    });
    expect(prepared).toHaveBeenCalledTimes(1);
    await act(async () => {
      renderer.update(
        <GTProvider locale="en" translations={{}}>
          <Capture environmentId={EnvironmentId.make("other")} />
        </GTProvider>,
      );
    });
    expect(registry.preparingId).toBeNull();
    expect(registry.prepareError).toBeNull();
    const disposed = Promise.withResolvers<unknown>();
    prepare.mockReturnValueOnce(disposed.promise);
    let disposedRequest!: Promise<void>;
    await act(async () => {
      disposedRequest = registry.prepare(agent, prepared);
    });
    await act(async () => renderer.unmount());
    await act(async () => {
      disposed.resolve({
        _tag: "Success",
        value: { agentId: agent.id, version: "4.0.0", distribution: "npx", prepared: true },
      });
      await disposedRequest;
    });
    expect(prepared).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => renderer.unmount());
  }
});
