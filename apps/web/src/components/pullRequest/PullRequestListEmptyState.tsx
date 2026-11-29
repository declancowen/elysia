import { RefreshIcon } from "~/components/ui/refresh-icon";
import { PlusIcon, SearchIcon } from "~/icons";
import { splitsSurrogatePair } from "@elysiatools/shared/assistantCitations";
import { T, useGT, Var } from "gt-react";
import { openCommandPalette } from "../../commandPaletteBus";
import { Button } from "../ui/button";
import { PullRequestGlyph } from "./pullRequestIcons";
import { PullRequestListGhost } from "./PullRequestGhosts";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  EmptyMedia,
} from "../ui/empty";

export function PullRequestListEmptyState({
  query,
  filtered,
  searching,
  hasProjects,
  canLoadMore,
  loadingMore,
  refreshing,
  onClearQuery,
  onLoadMore,
  onRefresh,
}: {
  query: string;
  filtered: boolean;
  searching: boolean;
  hasProjects: boolean;
  canLoadMore: boolean;
  loadingMore: boolean;
  refreshing: boolean;
  onClearQuery: () => void;
  onLoadMore: () => void;
  onRefresh: () => void;
}) {
  const gt = useGT();
  const shownQuery =
    query.length > 48
      ? `${query.slice(0, splitsSurrogatePair(query, 48) ? 47 : 48).trimEnd()}…`
      : query;
  if (!hasProjects) {
    return (
      <Empty>
        <EmptyMedia variant="illustration">
          <PullRequestGlyph.pullRequest aria-hidden />
        </EmptyMedia>
        <EmptyHeader>
          <EmptyTitle>
            <T>No projects in this workspace</T>
          </EmptyTitle>
          <EmptyDescription>
            <T>Add a project, and the pull requests from its repository appear here.</T>
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button size="sm" onClick={() => openCommandPalette({ open: "add-project" })}>
            <PlusIcon className="size-3.5" />
            <T>Add project</T>
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  if (searching) {
    return (
      <PullRequestListGhost
        rows={5}
        caption={gt("Searching every host for “{query}”", { query: shownQuery })}
      />
    );
  }

  if (query.length > 0) {
    return (
      <Empty>
        <EmptyMedia variant="illustration">
          <PullRequestGlyph.pullRequest aria-hidden />
        </EmptyMedia>
        <EmptyHeader>
          <EmptyTitle>
            <T>
              Nothing matches “<Var>{shownQuery}</Var>”
            </T>
          </EmptyTitle>
          <EmptyDescription>
            <T>
              The hosts were searched for it. Try fewer words, or search by number, author or
              branch.
            </T>
          </EmptyDescription>
        </EmptyHeader>
        <div className="flex flex-wrap justify-center gap-2">
          <Button size="sm" variant="outline" onClick={onClearQuery}>
            <SearchIcon className="size-3.5" />
            <T>Clear search</T>
          </Button>
          <Button size="sm" variant="outline" disabled={refreshing} onClick={onRefresh}>
            <RefreshIcon size="sm" refreshing={refreshing} />
            {refreshing ? gt("Checking...") : gt("Check again")}
          </Button>
        </div>
      </Empty>
    );
  }

  return (
    <Empty>
      <EmptyMedia variant="illustration">
        <PullRequestGlyph.pullRequest aria-hidden />
      </EmptyMedia>
      <EmptyHeader>
        <EmptyTitle>
          {filtered ? gt("Nothing under these filters") : gt("No pull requests")}
        </EmptyTitle>
        <EmptyDescription>
          {filtered
            ? gt("Widen the state, involvement or project filter to see more.")
            : gt("Pull requests from every project in this workspace appear here.")}
        </EmptyDescription>
      </EmptyHeader>
      <div className="flex flex-wrap justify-center gap-2">
        {canLoadMore ? (
          <Button size="sm" variant="outline" disabled={loadingMore} onClick={onLoadMore}>
            {loadingMore ? gt("Loading...") : gt("Load more pull requests")}
          </Button>
        ) : null}
        <Button size="sm" variant="outline" disabled={refreshing} onClick={onRefresh}>
          <RefreshIcon size="sm" refreshing={refreshing} />
          {refreshing ? gt("Checking...") : gt("Check again")}
        </Button>
      </div>
    </Empty>
  );
}
