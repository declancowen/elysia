import { T, useGT } from "gt-react";
import { namedClipboardTarget, useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { formatCalendarDateTime } from "@elysiatools/shared/dateFormat";
import { useBlocker, useNavigate } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useStableCallback } from "../../hooks/useStableCallback";
import { PageId, type Page } from "@elysiatools/contracts/page";
import { ProjectId, type EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@elysiatools/client-runtime/state/runtime";
import { useRegularProjects } from "../../hooks/useRegularProjects";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { ensureLocalApi } from "../../localApi";
import { ArrowLeftIcon, AlignBoxMiddleLeftIcon, Trash2Icon } from "../../icons";
import { Button } from "../ui/button";
import { SidebarInset } from "../ui/sidebar";
import { Select, SelectTrigger, SelectValue, SelectPopup, SelectItem } from "../ui/select";
import { useWorkspaceSideChat } from "../WorkspaceSideChat";
import { WorkspaceItemTabs } from "../WorkspaceItemTabs";
import { WorkspaceSurfaceHeader } from "../WorkspaceSurfaceHeader";
import { WorkspaceDetailsPanel } from "../WorkspaceDetailsPanel";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { Menu, MenuTrigger, MenuPopup, MenuRadioGroup, MenuRadioItem } from "../ui/menu";
import {
  pageHasUnsavedChanges,
  canAdoptPageSnapshot,
  reconcilePageSave,
  readPageCanvasWidth,
  writePageCanvasWidth,
} from "./PageDetailPage.logic";
import {
  AlertDialog,
  AlertDialogPopup,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
} from "../ui/alert-dialog";
import { PagesPage } from "./PagesPage";
import {
  WorkspaceRichTextEditor,
  type WorkspaceRichTextEditorHandle,
} from "../WorkspaceRichTextEditor";

export function PageDetailPage({ pageId }: { readonly pageId: string }) {
  const environmentId = usePrimaryEnvironmentId();
  const collection = useEnvironmentQuery(
    environmentId ? serverEnvironment.pagesLive({ environmentId, input: {} }) : null,
  );
  if (collection.data?.pages.some((page) => page.id === pageId && page.kind === "folder"))
    return <PagesPage key={pageId} folderId={PageId.make(pageId)} />;
  return environmentId ? (
    <PageDetail key={`${environmentId}:${pageId}`} environmentId={environmentId} pageId={pageId} />
  ) : (
    <SidebarInset variant="standalone">
      <p role="status" className="p-6 text-sm text-muted-foreground">
        <T>Connecting…</T>
      </p>
    </SidebarInset>
  );
}
function PageDetail({
  environmentId,
  pageId,
}: {
  readonly environmentId: EnvironmentId;
  readonly pageId: string;
}) {
  const gt = useGT();
  const validId = /^page-[0-9a-f-]{36}$/.test(pageId);
  const query = useEnvironmentQuery(
    validId ? serverEnvironment.page({ environmentId, input: { id: PageId.make(pageId) } }) : null,
  );
  const live = useEnvironmentQuery(serverEnvironment.pagesLive({ environmentId, input: {} }));
  const source = query.data?.page;
  const [saved, setSaved] = useState<Page | null>(null);
  const [draft, setDraft] = useState<Page | null>(null);
  const activePage = draft ?? source;
  const [panelOpen, setPanelOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [reloadOpen, setReloadOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    target: namedClipboardTarget("page draft"),
    onError: (error) => setError(error.message),
  });
  const sideChat = useWorkspaceSideChat({
    environmentId,
    target: saved ? { kind: "page", id: saved.id } : null,
    title: draft?.title ?? saved?.title ?? "",
    projectId: saved?.projectId ?? null,
    onOpen: () => setPanelOpen(false),
  });
  const submitting = useRef(false);
  const detailsAnchor = useRef<HTMLButtonElement>(null);
  const bodyEditor = useRef<WorkspaceRichTextEditorHandle>(null);
  const [width, setWidth] = useState(() =>
    readPageCanvasWidth(typeof window === "undefined" ? undefined : window.localStorage),
  );
  const leaving = useRef(false);
  const savePage = useAtomCommand(serverEnvironment.savePage);
  const deletePage = useAtomCommand(serverEnvironment.deletePage);
  const navigate = useNavigate();
  const allProjects = useRegularProjects(false);
  const projects = allProjects.filter((project) => project.environmentId === environmentId);
  const latest = useRef({ draft, saved, removed: false, newer: false });
  const inFlight = useRef<Promise<boolean> | null>(null);
  const dirty = pageHasUnsavedChanges(draft, saved);
  const summary = live.data?.pages.find((page) => page.id === pageId);
  const removed = Boolean(live.data && !summary);
  const newer = Boolean(saved && summary && summary.revision > saved.revision);
  // oxlint-disable-next-line elysia/no-unreasoned-state-sync -- Publish committed page state to asynchronous saves and navigation guards.
  useLayoutEffect(() => {
    latest.current = { draft, saved, removed, newer };
  }, [draft, saved, removed, newer]);
  if (source && canAdoptPageSnapshot(source, summary, saved, dirty)) {
    setSaved(source);
    setDraft(source);
  }
  const refresh = query.refresh;
  // oxlint-disable-next-line elysia/no-unreasoned-state-sync -- Refresh the detail query when the server publishes a newer revision.
  useEffect(() => {
    if (summary && (!source || source.revision < summary.revision)) refresh();
  }, [summary, source, refresh]);
  const save = useStableCallback((): Promise<boolean> => {
    if (inFlight.current) return inFlight.current;
    const {
      draft: submitted,
      saved: baseline,
      removed: deleted,
      newer: conflicted,
    } = latest.current;
    if (
      !submitted ||
      !baseline ||
      !submitted.title.trim() ||
      submitting.current ||
      deleted ||
      conflicted
    )
      return Promise.resolve(false);
    submitting.current = true;
    setPending(true);
    setError(null);
    const operation = (async () => {
      const result = await savePage({
        environmentId,
        input: {
          id: submitted.id,
          expectedRevision: baseline.revision,
          title: submitted.title.trim(),
          content: submitted.content,
          projectId: submitted.projectId,
        },
      });
      if (result._tag === "Failure") {
        if (!isAtomCommandInterrupted(result)) setError(String(squashAtomCommandFailure(result)));
        return false;
      }
      const reconciled = reconcilePageSave(latest.current.draft, submitted, result.value.page);
      latest.current.saved = result.value.page;
      latest.current.draft = reconciled;
      setSaved(result.value.page);
      setDraft(reconciled);
      return true;
    })();
    inFlight.current = operation.finally(() => {
      submitting.current = false;
      inFlight.current = null;
      setPending(false);
    });
    return inFlight.current;
  });
  useBlocker({
    withResolver: false,
    shouldBlockFn: async () => {
      if (leaving.current || !pageHasUnsavedChanges(latest.current.draft, latest.current.saved))
        return false;
      while (pageHasUnsavedChanges(latest.current.draft, latest.current.saved)) {
        if (!(await save())) {
          setError(
            (current) =>
              current ??
              "Your changes could not be saved. Stay on this page and retry after resolving the issue.",
          );
          return true;
        }
      }
      return false;
    },
    enableBeforeUnload: () =>
      pageHasUnsavedChanges(latest.current.draft, latest.current.saved) && !leaving.current,
  });
  // oxlint-disable-next-line elysia/no-unreasoned-state-sync -- Debounce persistence and cancel the pending save when edits or ownership change.
  useEffect(() => {
    if (!dirty || pending || error || newer || removed || deleteOpen || !draft?.title.trim())
      return;
    const timer = window.setTimeout(() => {
      void save();
    }, 650);
    return () => window.clearTimeout(timer);
  }, [dirty, pending, error, newer, removed, deleteOpen, draft, save]);
  const remove = async () => {
    if (!saved || submitting.current) return;
    submitting.current = true;
    setPending(true);
    setError(null);
    const result = await deletePage({ environmentId, input: { id: saved.id } });
    submitting.current = false;
    setPending(false);
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) setError(String(squashAtomCommandFailure(result)));
      return;
    }
    leaving.current = true;
    void navigate({ to: "/pages" });
  };
  const reload = () => {
    setDraft(saved);
    setReloadOpen(false);
    setError(null);
    query.refresh();
  };
  const leaveDeletedPage = async () => {
    try {
      if (
        !(await ensureLocalApi().dialogs.confirm(
          gt`Leave this page and discard the unsaved draft?`,
          {
            variant: "destructive",
          },
        ))
      )
        return;
      leaving.current = true;
      await navigate({ to: "/pages" });
    } catch {
      leaving.current = false;
      setError(gt`Could not return to Pages. Your draft is still here.`);
    }
  };
  return (
    <SidebarInset variant="standalone" className="min-h-0 overflow-hidden">
      <WorkspaceItemTabs
        target={
          activePage
            ? {
                kind: "page",
                environmentId,
                id: activePage.id,
                title: activePage.title,
              }
            : null
        }
      />
      <WorkspaceSurfaceHeader
        divider={false}
        title={
          <Button
            variant="ghost-muted"
            onClick={() => {
              void navigate({ to: "/pages" });
            }}
          >
            <ArrowLeftIcon />
            <T>Pages</T>
          </Button>
        }
        actions={
          <div className="flex shrink-0 items-center gap-2">
            <span role="status" className="text-xs text-muted-foreground">
              {pending
                ? gt`Saving…`
                : error || (newer && dirty)
                  ? gt`Not saved`
                  : dirty
                    ? gt`Waiting to save…`
                    : saved
                      ? gt`Saved`
                      : ""}
            </span>
            <Menu>
              <MenuTrigger
                render={<Button variant="ghost-muted" size="sm" />}
                aria-label={gt`Page canvas width`}
              >
                {width === "surface" ? gt`Full width` : gt`Centered`}
              </MenuTrigger>
              <MenuPopup align="end">
                <MenuRadioGroup
                  value={width}
                  onValueChange={(value) => {
                    if (value !== "readable" && value !== "surface") return;
                    setWidth(value);
                    writePageCanvasWidth(
                      value,
                      typeof window === "undefined" ? undefined : window.localStorage,
                    );
                  }}
                >
                  <MenuRadioItem value="readable">
                    <T>Centered</T>
                  </MenuRadioItem>
                  <MenuRadioItem value="surface">
                    <T>Full width</T>
                  </MenuRadioItem>
                </MenuRadioGroup>
              </MenuPopup>
            </Menu>
            <Button
              variant="ghost-muted"
              size="icon"
              aria-label={gt`Page details`}
              aria-expanded={panelOpen}
              ref={detailsAnchor}
              onClick={() => {
                sideChat.close();
                setPanelOpen((open) => !open);
              }}
              disabled={!saved}
            >
              <AlignBoxMiddleLeftIcon />
            </Button>
          </div>
        }
      />
      <div className="flex min-h-0 flex-1 items-start gap-5 overflow-y-auto px-5 pb-5">
        <div className="min-w-0 flex-1">
          {!validId || ((query.error || removed) && !draft) ? (
            <p role="alert" className="p-6 text-sm text-destructive">
              {query.error ?? gt`Page not found.`}
            </p>
          ) : !draft ? (
            <p role="status" className="p-6 text-sm text-muted-foreground">
              <T>Loading page…</T>
            </p>
          ) : (
            <WorkspacePageContainer width={width}>
              {removed ? (
                <div className="space-y-2 text-sm">
                  <p role="alert" className="text-destructive">
                    {dirty
                      ? gt`This page was deleted. Your unsaved draft is still visible here.`
                      : gt`This page was deleted.`}
                  </p>
                  {dirty ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          const heading = document.createElement("h1");
                          heading.textContent = draft.title;
                          copyToClipboard(`${heading.outerHTML}\n${draft.content}`, undefined);
                        }}
                      >
                        {isCopied ? gt`Copied` : gt`Copy draft as HTML`}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => void leaveDeletedPage()}>
                        <T>Leave page</T>
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : newer && dirty ? (
                <div
                  role="status"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm"
                >
                  <span>
                    <T>This page has newer edits. Your draft has been preserved.</T>
                  </span>
                  <Button size="sm" variant="outline" onClick={() => setReloadOpen(true)}>
                    <T>Reload latest</T>
                  </Button>
                </div>
              ) : null}
              {error ? (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                  {!removed ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setError(null);
                        void save();
                      }}
                    >
                      <T>Retry save</T>
                    </Button>
                  ) : null}
                </p>
              ) : null}
              <div className="text-3xl font-medium">
                <input
                  type="text"
                  className="w-full min-w-0 rounded-sm bg-transparent text-3xl font-medium text-foreground outline-none placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                  aria-label={gt`Page title`}
                  placeholder={gt`Page title`}
                  maxLength={200}
                  disabled={removed}
                  value={draft.title}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      bodyEditor.current?.focus();
                    }
                  }}
                  onChange={(event) => {
                    const title = event.target.value;
                    setDraft((current) => (current ? { ...current, title } : current));
                  }}
                />
              </div>
              <WorkspaceRichTextEditor
                ref={bodyEditor}
                value={draft.content}
                onChange={(content) =>
                  setDraft((current) => (current ? { ...current, content } : current))
                }
                disabled={removed}
              />
            </WorkspacePageContainer>
          )}
        </div>
        <WorkspaceDetailsPanel
          label={gt`Page details`}
          open={panelOpen}
          onOpenChange={setPanelOpen}
          anchor={detailsAnchor}
        >
          <h2 className="mb-5 text-base font-medium">
            <T>Page details</T>
          </h2>
          {draft ? (
            <div className="space-y-6">
              <div className="flex flex-col gap-2">
                <label id="page-project-label" className="text-sm">
                  <T>Project</T>
                </label>
                <Select
                  value={
                    projects.some((project) => project.id === draft.projectId)
                      ? draft.projectId
                      : "none"
                  }
                  disabled={removed}
                  onValueChange={(value) => {
                    if (value)
                      setDraft((current) =>
                        current
                          ? {
                              ...current,
                              projectId: value === "none" ? null : ProjectId.make(value),
                            }
                          : current,
                      );
                  }}
                >
                  <SelectTrigger aria-labelledby="page-project-label">
                    <SelectValue>
                      {projects.find((project) => project.id === draft.projectId)?.title ??
                        gt`No Project`}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectPopup alignItemWithTrigger={false}>
                    <SelectItem value="none">
                      <T>No Project</T>
                    </SelectItem>
                    {projects.map((project) => (
                      <SelectItem key={project.id} value={project.id}>
                        {project.title}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>
              <dl className="space-y-4 text-sm">
                <div>
                  <dt className="text-muted-foreground">
                    <T>Created</T>
                  </dt>
                  <dd className="mt-1">{formatCalendarDateTime(draft.createdAt)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">
                    <T>Updated</T>
                  </dt>
                  <dd className="mt-1">
                    {formatCalendarDateTime(saved?.updatedAt ?? draft.updatedAt)}
                  </dd>
                </div>
              </dl>
              <div className="flex flex-col">
                <Button
                  variant="outline"
                  disabled={pending || removed}
                  onClick={() => setDeleteOpen(true)}
                >
                  <Trash2Icon />
                  <T>Delete page</T>
                </Button>
              </div>
            </div>
          ) : null}
        </WorkspaceDetailsPanel>
      </div>
      <AlertDialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (!pending) setDeleteOpen(open);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>Delete page?</T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              <T>This permanently removes this page and its content from Elysia.</T>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="outline" disabled={pending} onClick={() => setDeleteOpen(false)}>
              <T>Cancel</T>
            </Button>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() => {
                void remove();
              }}
            >
              {pending ? gt`Deleting…` : gt`Delete page`}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
      <AlertDialog open={reloadOpen} onOpenChange={setReloadOpen}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>Reload this page?</T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              <T>Your unsaved edits will be replaced by the latest saved version.</T>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="outline" onClick={() => setReloadOpen(false)}>
              <T>Keep editing</T>
            </Button>
            <Button variant="outline" onClick={reload}>
              <T>Reload latest</T>
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
      {sideChat.panel}
    </SidebarInset>
  );
}
