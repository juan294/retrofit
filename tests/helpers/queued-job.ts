import { startCrawlJob } from "@/lib/analysis/capacity";
import type { JobDeps, StartOptions } from "@/lib/crawl/jobs";

/** Fail the fixture unless production admission created or reused a job. */
export async function startOrJoinCrawl(deps: JobDeps, origin: string, options?: StartOptions) {
  const result = await startCrawlJob(deps, origin, options);
  if (!result.ok) throw new Error(result.code);
  return { jobId: result.job.id, created: result.created };
}
