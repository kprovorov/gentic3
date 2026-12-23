import type { PullRequestChangeBreakdown } from "@gentic/contracts";
import { summarizeChangedFiles } from "@gentic/shared/changedFileKind";
import type { ProviderFileStats } from "@gentic/source-control-core/server/PullRequestProvider";

export function toChangeBreakdown(stats: ProviderFileStats): PullRequestChangeBreakdown {
  if (stats.truncated) return null;
  return summarizeChangedFiles(stats.files);
}
