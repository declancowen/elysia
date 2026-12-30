import { readNewThreadProjectRef } from "../lib/newThreadProject";
import { deadlineAfter } from "@elysiatools/client-runtime/clock";
import { T, useGT } from "gt-react";
import { useRegularProjects } from "../hooks/useRegularProjects";
import { CONNECTIONS_ENABLED } from "@elysiatools/contracts/forkPolicy";
import { APP_DISPLAY_NAME } from "../branding";
import { hasCloudPublicConfig } from "../cloud/publicConfig";
import { isLocalEnvironmentDisabled } from "../localEnvironment";
import { RefreshIcon } from "~/components/ui/refresh-icon";
import { scopeProjectRef } from "@elysiatools/client-runtime/environment";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { LinkIcon, PlusIcon } from "~/icons";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { isElectron } from "../env";
import { AgentsPage } from "../components/agents/AgentsPage";
import { useAgentSidebarStore } from "../components/agents/agentSidebarStore";
import { NoProjectsHero } from "../components/NoProjectsHero";
import { Button } from "../components/ui/button";
import { HostedEmptyState } from "../components/HostedEmptyState";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../components/ui/empty";
import { SidebarInset } from "../components/ui/sidebar";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { pickHomeProject } from "../homeDraft";
import { useDeadlinePassed } from "../hooks/useDeadline";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import {
  readProject,
  useAllEnvironmentShellsBootstrapped,
  useVisibleThreadShells,
} from "../state/entities";
import {
  useConnectedEnvironmentIds,
  useEnvironments,
  usePrimaryEnvironment,
} from "../state/environments";
import { expectsPrimaryEnvironment, useEnvironmentShellHasSnapshot } from "../state/shell";

const PRIMARY_STARTUP_TIMEOUT_MS = 5_000;

function ChatIndexRouteView() {
  const { authGateState } = Route.useRouteContext();
  const { environments, isReady } = useEnvironments();
  const agentsActive = useAgentSidebarStore((state) => state.active);

  if (authGateState.status === "hosted-static") {
    if (!isReady) return null;
    if (environments.length === 0) {
      return CONNECTIONS_ENABLED ? <HostedEmptyState /> : <HostedStaticOnboardingState />;
    }
  }

  return agentsActive ? <AgentsPage /> : <IndexDraftLanding />;
}

function IndexDraftLanding() {
  const projects = useRegularProjects();
  const threads = useVisibleThreadShells();
  const bootstrapped = useAllEnvironmentShellsBootstrapped();
  const primary = usePrimaryEnvironment();
  const primaryHasSnapshot = useEnvironmentShellHasSnapshot(primary?.environmentId ?? null);
  const connected = useConnectedEnvironmentIds();
  const handleNewThread = useNewThreadHandler();
  const router = useRouter();
  // Read at effect time; this page can stay mounted while the router is already navigating away.
  const isStillOnIndex = useEffectEvent(() => router.state.location.pathname === "/");
  const startedAttemptRef = useRef<number | null>(null);
  const [startState, setStartState] = useState({ failed: false, retryRequest: 0 });

  // A linked machine's cache can beat primary discovery. Bound the wait in case
  // discovery fails before the primary even has a connection state.
  const [deadline] = useState(() => deadlineAfter(PRIMARY_STARTUP_TIMEOUT_MS));
  const phase = primary?.connection.phase ?? "available";
  const starting = phase === "available" || phase === "connecting";
  const waitingForPrimary =
    !bootstrapped &&
    !primaryHasSnapshot &&
    (starting || phase === "connected") &&
    expectsPrimaryEnvironment();
  const timedOut = useDeadlinePassed(waitingForPrimary ? deadline : null);

  const homeProject = pickHomeProject({
    projects,
    threads,
    connectedEnvironmentIds: connected,
    primary,
  });
  const mostRecentProject = waitingForPrimary && !timedOut ? null : homeProject;
  const attempt = startState.retryRequest;

  // oxlint-disable-next-line elysia/no-unreasoned-state-sync -- Synchronizes the index route with the asynchronously discovered project by opening its draft through the router, without replacing navigation away.
  useEffect(() => {
    // Starting a draft after the user has left would replace the page they picked.
    if (mostRecentProject === null || startedAttemptRef.current === attempt || !isStillOnIndex()) {
      return;
    }
    const projectRef = scopeProjectRef(mostRecentProject.environmentId, mostRecentProject.id);
    if (readProject(projectRef) === null) {
      return;
    }
    startedAttemptRef.current = attempt;
    void handleNewThread(readNewThreadProjectRef(projectRef), { replace: true })
      .then((opened) => {
        if (opened === null) {
          setStartState((state) => ({ ...state, retryRequest: state.retryRequest + 1 }));
        }
      })
      .catch(() => {
        setStartState((state) => ({ ...state, failed: true }));
      });
  }, [attempt, handleNewThread, mostRecentProject]);

  if (mostRecentProject !== null) {
    return startState.failed ? (
      <DraftStartError
        onRetry={() => {
          setStartState((state) => ({
            failed: false,
            retryRequest: state.retryRequest + 1,
          }));
        }}
      />
    ) : null;
  }
  // A pending environment cannot prove the workspace is empty.
  return bootstrapped ? <NoProjectsHero /> : null;
}

function DraftStartError({ onRetry }: { readonly onRetry: () => void }) {
  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      {isElectron ? <WorkspacePageHeader electron /> : null}
      <Empty className="flex-1">
        <EmptyHeader className="max-w-md">
          <EmptyTitle>
            <T>Couldn’t start a new thread</T>
          </EmptyTitle>
          <EmptyDescription>
            <T>The project is still available. Try opening the draft again.</T>
          </EmptyDescription>
          <div className="mt-5 flex justify-center">
            <Button size="sm" onClick={onRetry}>
              <RefreshIcon size="md" />
              <T>Try again</T>
            </Button>
          </div>
        </EmptyHeader>
      </Empty>
    </SidebarInset>
  );
}

export const Route = createFileRoute("/_chat/")({
  component: ChatIndexRouteView,
});

function HostedStaticOnboardingState() {
  const gt = useGT();
  const cloudEnabled = hasCloudPublicConfig();
  const localEnvironmentOff = isLocalEnvironmentDisabled();
  const description = !CONNECTIONS_ENABLED
    ? "Start the Elysia desktop app or local command-line server to continue."
    : localEnvironmentOff
      ? "The local environment is turned off. Connect a remote environment, or turn the local environment back on in Connections."
      : cloudEnabled
        ? "Enable Connections on that machine, then open Connections here to sign in with the same account. You can also add the machine using a pairing link."
        : "Open Connections and add that machine using its pairing link. This app must be able to reach it.";

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden bg-background">
        <WorkspacePageHeader electron={isElectron} className="border-b border-border">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-foreground md:text-muted-foreground/60">
              {APP_DISPLAY_NAME}
            </span>
          </div>
        </WorkspacePageHeader>

        <Empty className="flex-1">
          <div className="w-full max-w-xl rounded-3xl border border-border/55 bg-card/20 px-8 py-12 shadow-sm/5">
            <EmptyHeader className="max-w-none">
              <div className="mx-auto mb-5 flex size-11 items-center justify-center rounded-xl border border-border/70 bg-background/70 text-muted-foreground">
                <LinkIcon className="size-5" />
              </div>
              <EmptyTitle>
                {CONNECTIONS_ENABLED
                  ? gt`Connect to a computer running Elysia`
                  : gt`Start Elysia on this computer`}
              </EmptyTitle>
              <EmptyDescription>
                <T>
                  This app connects to Elysia running on your computer or a server. Start the Elysia
                  desktop app or command-line server on that machine and keep it running.
                </T>
              </EmptyDescription>
              <EmptyDescription>{description}</EmptyDescription>
              {CONNECTIONS_ENABLED ? (
                <div className="mt-6 flex justify-center">
                  <Button render={<Link to="/settings/connections" />} size="sm">
                    <PlusIcon className="size-4" />
                    <T>Open Connections</T>
                  </Button>
                </div>
              ) : null}
            </EmptyHeader>
          </div>
        </Empty>
      </div>
    </SidebarInset>
  );
}
