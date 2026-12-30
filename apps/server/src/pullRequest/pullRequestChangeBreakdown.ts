import type { PullRequestChangeBreakdown } from "@elysiatools/contracts/pullRequest";
import { summarizeChangedFiles } from "@elysiatools/shared/changedFileKind";
import type { ProviderFileStats } from "@elysiatools/source-control-core/server/PullRequestProvider";

export function toChangeBreakdown(stats: ProviderFileStats): PullRequestChangeBreakdown {
  if (stats.truncated) return null;
  return summarizeChangedFiles(stats.files);
}
