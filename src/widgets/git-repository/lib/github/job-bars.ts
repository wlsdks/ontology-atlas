import type { CheckJob, GithubRunJobs } from "@/shared/contract/git-history";

/** While a run goes on, what is known of it takes so much of the track. */
export const SEEN_UP_TO = 78;

/** Per cent of the run's track. */
export interface JobBar {
  wait: { from: number; to: number } | null;
  work: { from: number; to: number } | null;
  /** Where the step that failed begins. */
  failedFrom: number | null;
}

const LEAST_WORK = 0.6;
const ms = (moment: string | null) => (moment === null ? null : Date.parse(moment));

/** The bars of a run's jobs on one scale, from its start to its end, or to when it was seen. */
export function jobBars(run: Pick<GithubRunJobs, "askedAt" | "startedAt" | "endedAt" | "jobs">): (job: CheckJob) => JobBar {
  const isOver = run.endedAt !== null;
  const known = run.jobs.flatMap(({ queuedAt, startedAt, endedAt }) => [queuedAt, startedAt, endedAt].flatMap((at) => ms(at) ?? []));
  const start = Math.min(ms(run.startedAt) ?? Infinity, ...known);
  const seen = isOver ? Math.max(ms(run.endedAt)!, ...known) : Date.parse(run.askedAt);
  const span = Math.max(1, seen - start);
  const at = (moment: number) => Math.min(100, Math.max(0, ((moment - start) / span) * (isOver ? 100 : SEEN_UP_TO)));
  return ({ state, queuedAt, startedAt, endedAt, step }) => {
    const [queued, began] = [ms(queuedAt), ms(startedAt)];
    if (state === "queued" || (began === null && queued === null)) return { wait: null, work: null, failedFrom: null };
    if (began === null || state === "waiting") return { wait: { from: at(queued ?? began!), to: at(seen) }, work: null, failedFrom: null };
    const ended = ms(endedAt) ?? seen;
    const from = Math.min(at(began), 100 - LEAST_WORK);
    const to = Math.max(at(ended), from + LEAST_WORK);
    const failed = state === "failed" ? ms(step?.startedAt ?? null) : null;
    return {
      wait: queued !== null && queued < began ? { from: at(queued), to: from } : null,
      work: { from, to },
      failedFrom: failed === null ? null : Math.min(Math.max(from, at(failed)), to - LEAST_WORK / 2),
    };
  };
}

/** How long a job worked, up to when it was seen; `null` before it began. */
export function workedMs({ startedAt, endedAt, state }: CheckJob, askedAt: string): number | null {
  if (startedAt === null || state === "queued" || state === "waiting") return null;
  return Math.max(0, Date.parse(endedAt ?? askedAt) - Date.parse(startedAt));
}
