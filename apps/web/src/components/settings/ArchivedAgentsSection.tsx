import { T, useGT } from "gt-react";
import { type EnvironmentId } from "@elysiatools/contracts";
import { settlePromise, squashAtomCommandFailure } from "@elysiatools/client-runtime/state/runtime";
import { RotateCcwIcon, ChannelIcon } from "~/icons";
import { useRef, useState } from "react";
import { useEnvironments } from "../../state/environments";
import { useProjects } from "../../state/entities";
import { projectEnvironment } from "../../state/projects";
import { useAtomCommand } from "../../state/use-atom-command";
import { type Project } from "../../types";
import { AgentAvatar } from "../agents/AgentAvatar";
import { Button } from "../ui/button";
import { SettingsRow, SettingsSection } from "./settingsLayout";

export function ArchivedAgentsSection({
  environmentIds,
  channels = false,
}: {
  environmentIds: ReadonlyArray<EnvironmentId>;
  channels?: boolean;
}) {
  const gt = useGT();
  const projects = useProjects();
  const { environments } = useEnvironments();
  const scope = new Set(environmentIds);
  const agents = projects
    .filter(
      (project) =>
        scope.has(project.environmentId) &&
        project.agentProfile?.archived &&
        !!project.agentProfile.group === channels,
    )
    .toSorted((a, b) => a.title.localeCompare(b.title));
  return (
    <SettingsSection title={channels ? gt("Archived channels") : gt("Archived agents")}>
      {agents.length === 0 ? (
        <SettingsRow
          title={channels ? gt("No archived channels") : gt("No archived agents")}
          description={
            channels
              ? gt("Archived channels will appear here. Their conversations are preserved.")
              : gt(
                  "Archived agents will appear here. Their conversations and memory are preserved.",
                )
          }
        />
      ) : (
        agents.map((project) => (
          <ArchivedAgentRow
            key={`${project.environmentId}:${project.id}`}
            project={project}
            connected={environments.some(
              (environment) =>
                environment.environmentId === project.environmentId &&
                environment.connection.phase === "connected",
            )}
          />
        ))
      )}
    </SettingsSection>
  );
}

function ArchivedAgentRow({ project, connected }: { project: Project; connected: boolean }) {
  const gt = useGT();
  const updateProject = useAtomCommand(projectEnvironment.update, { reportFailure: false });
  const pendingRef = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const profile = project.agentProfile!;
  async function restore() {
    if (pendingRef.current || !connected || !profile.archived) return;
    pendingRef.current = true;
    setPending(true);
    setError(null);
    await settlePromise(async () => {
      const result = await updateProject({
        environmentId: project.environmentId,
        input: { projectId: project.id, agentProfile: { ...profile, archived: false } },
      });
      if (result._tag === "Failure") throw squashAtomCommandFailure(result);
    })
      .then((result) => {
        if (result._tag === "Failure") {
          const cause = squashAtomCommandFailure(result);
          setError(
            cause instanceof Error ? cause.message : gt("Could not restore this agent. Try again."),
          );
        }
      })
      .finally(() => {
        pendingRef.current = false;
        setPending(false);
      });
  }
  return (
    <SettingsRow
      title={
        <span className="inline-flex items-center gap-2">
          {profile.group ? (
            <ChannelIcon className="size-4" />
          ) : (
            <AgentAvatar avatar={profile.avatar} />
          )}
          {project.title}
        </span>
      }
      description={profile.title ?? gt("Conversation and memory preserved.")}
      control={
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={gt("Restore {title}", { title: project.title })}
          disabled={pending || !connected}
          onClick={() => {
            void restore();
          }}
        >
          <RotateCcwIcon className="size-3.5" />
          {pending ? gt("Restoring…") : gt("Restore")}
        </Button>
      }
    >
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : !connected ? (
        <p className="text-sm text-muted-foreground">
          <T>Reconnect this environment to restore the agent.</T>
        </p>
      ) : null}
    </SettingsRow>
  );
}
