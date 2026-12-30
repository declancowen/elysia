import {
  type EnvironmentId,
  type ProjectId,
  type ThreadId,
} from "@elysiatools/contracts/baseSchemas";
import { type ElysiaProjectFileScript } from "@elysiatools/contracts/elysiaProjectFile";
import { renderEnglishMarkup as renderToStaticMarkup } from "../../test/englishUi";
import { PopoverCreateHandle } from "../ui/popover";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { ThreadDetailsPanel } from "./ThreadDetailsPanel";

const testState = vi.hoisted(() => ({
  useElysiaProjectFileState: vi.fn(),
  projectScriptsControl: vi.fn(),
}));

vi.mock("../../hooks/useElysiaProjectFileScripts", () => ({
  useElysiaProjectFileState: (...args: ReadonlyArray<unknown>) =>
    testState.useElysiaProjectFileState(...args),
}));
vi.mock("../BranchToolbar", () => ({
  BranchToolbar: () => null,
}));
vi.mock("../ProjectScriptsControl", () => ({
  default: (props: unknown) => {
    testState.projectScriptsControl(props);
    return null;
  },
}));
vi.mock("./ThreadAutomationsPanel", () => ({
  ThreadAutomationsPanel: () => null,
}));
vi.mock("./ThreadRelationshipsControl", () => ({
  ThreadRelationshipsPanel: () => null,
}));
vi.mock("./ThreadDetailsBlocks", () => ({
  ThreadDetailsBlocks: ({ blocks }: { blocks: Record<string, React.ReactNode> }) => blocks.scripts,
}));
vi.mock("./ThreadDetailsCard", () => ({
  ThreadDetailsCard: ({ children }: { children: (density: "full") => React.ReactNode }) =>
    children("full"),
}));

describe("ThreadDetailsPanel", () => {
  beforeEach(() => {
    testState.useElysiaProjectFileState.mockReset();
    testState.projectScriptsControl.mockReset();
  });

  it("passes checked-in elysia.json scripts to the project scripts control", () => {
    const environmentId = "environment:thread-details" as EnvironmentId;
    const gitCwd = "/tmp/thread-details-project";
    const fileScripts = [
      {
        name: "Check project",
        command: "vp check",
        icon: "test",
      },
    ] satisfies ReadonlyArray<ElysiaProjectFileScript>;
    testState.useElysiaProjectFileState.mockReturnValue({
      status: "valid",
      file: null,
      scripts: fileScripts,
      refresh: vi.fn(),
    });

    const props: React.ComponentProps<typeof ThreadDetailsPanel> = {
      taskList: null,
      composerDraftTarget: { environmentId, threadId: "thread:thread-details" as ThreadId },
      workspaceMutationId: null,
      offersWorkspaceModes: true,
      usage: {
        providerInstanceId: null,
        model: null,
        sources: [],
        contextWindow: null,
      },
      anchor: { current: null },
      handle: PopoverCreateHandle(),
      environmentId,
      threadId: "thread:thread-details" as ThreadId,
      projectId: "project:thread-details" as ProjectId,
      worktreePath: null,
      isServerThread: true,
      openInShortcutEnabled: false,
      activeProjectName: undefined,
      activeProjectScripts: [],
      preferredScriptId: null,
      keybindings: [],
      availableEditors: [],
      showOpenInPicker: false,
      gitCwd,
      isGitRepo: false,
      envLocked: false,
      availableEnvironments: [],
      onEnvironmentChange: vi.fn(),
      onEnvModeChange: vi.fn(),
      envMode: "local",
      startFromOrigin: false,
      onStartFromOriginChange: vi.fn(),
      onComposerFocusRequest: vi.fn(),
      onRunProjectScript: vi.fn(),
      onAddProjectScript: vi.fn() as React.ComponentProps<
        typeof ThreadDetailsPanel
      >["onAddProjectScript"],
      onUpdateProjectScript: vi.fn() as React.ComponentProps<
        typeof ThreadDetailsPanel
      >["onUpdateProjectScript"],
      onDeleteProjectScript: vi.fn() as React.ComponentProps<
        typeof ThreadDetailsPanel
      >["onDeleteProjectScript"],
    };

    renderToStaticMarkup(<ThreadDetailsPanel {...props} />);

    expect(testState.useElysiaProjectFileState).toHaveBeenCalledWith(environmentId, gitCwd);
    expect(testState.projectScriptsControl).toHaveBeenCalledWith(
      expect.objectContaining({
        displayMode: "panel",
        scripts: [],
        fileScripts,
      }),
    );
  });
});
