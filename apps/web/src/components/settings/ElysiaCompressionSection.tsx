import { useGT } from "gt-react";
import { useState } from "react";
import {
  isElysiaCompressionMethod,
  resolveElysiaCompressionControl,
  type ProviderAuthState,
} from "@elysiatools/contracts/providerSetup";
import { type EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import { type ProviderInstanceId } from "@elysiatools/contracts/providerInstance";
import { type ServerProvider } from "@elysiatools/contracts/server";
import { settlePromise } from "@elysiatools/client-runtime/state/runtime";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentQuery } from "../../state/query";
import { useAtomCommand } from "../../state/use-atom-command";
import { Switch } from "../ui/switch";
import { Button } from "../ui/button";
import { SettingsRow, SettingsSection } from "./settingsLayout";

function compressionPresentation(
  auth: ProviderAuthState | null | undefined,
  usingProxy: boolean,
  required: boolean,
) {
  const { methods = [], phase, methodId, message } = auth ?? {};
  const compressionAction = isElysiaCompressionMethod(methodId);
  return {
    ...resolveElysiaCompressionControl(methods, usingProxy, required),
    active: ["starting", "waiting", "verifying"].some((activePhase) => phase === activePhase),
    message: compressionAction ? message : null,
    failed: compressionAction && phase === "failed",
  };
}

export function ElysiaCompressionSection({
  environmentId,
  instanceId,
  provider,
  disabled,
}: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly provider: ServerProvider | undefined;
  readonly disabled: boolean;
}) {
  const gt = useGT();
  const target = { environmentId, input: { instanceId } };
  const { data: auth } = useEnvironmentQuery(serverEnvironment.providerAuthState(target));
  const start = useAtomCommand(serverEnvironment.startProviderAuth, {
    label: "Change compression",
  });
  const [pending, setPending] = useState(false);
  const compression = provider?.elysiaCompression;
  const { status, active, enabled, required, methodId, message, failed } = compressionPresentation(
    auth,
    compression?.enabled ?? false,
    compression?.required ?? false,
  );
  if (!methodId && !compression) return null;

  function change() {
    if (!methodId) return;
    setPending(true);
    void settlePromise(() => start({ environmentId, input: { instanceId, methodId } })).finally(
      () => setPending(false),
    );
  }

  return (
    <SettingsSection title={gt`Compression`}>
      <SettingsRow
        title={gt`Context compression`}
        status={status}
        description={
          <span role={failed ? "alert" : "status"}>
            {message ??
              (status === "On"
                ? gt`Elysia routes requests through the local compression proxy.`
                : required
                  ? gt`Compression is required by the Elysia CLI. Repair the local proxy to restore it.`
                  : gt`Elysia sends requests directly to the gateway.`)}
          </span>
        }
        control={
          required ? (
            <Button disabled={disabled || pending || active || !methodId} onClick={change}>
              {pending || active ? gt`Repairing…` : gt`Repair`}
            </Button>
          ) : (
            <Switch
              aria-label={gt`Context compression`}
              aria-busy={pending || active}
              checked={enabled}
              disabled={disabled || pending || active || !methodId}
              onCheckedChange={change}
            />
          )
        }
      />
    </SettingsSection>
  );
}
