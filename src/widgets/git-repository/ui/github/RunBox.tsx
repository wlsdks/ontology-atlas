import { Fragment, useId, useState } from "react";
import { ChevronRight } from "lucide-react";
import { useTranslations } from "use-intl";

import type { CheckJob, CheckRun, GithubRunJobs } from "@/shared/contract/git-history";
import { cn } from "@/shared/lib/cn";
import { useDelayedVisible } from "@/shared/lib/render-timing/use-presence";
import { Button, RowButton } from "@/shared/ui";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import { GIT_LIST_GROUND } from "@/shared/ui/tokens/git-frame";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { markOf, foldPassed } from "../../lib/github/check-states";
import { jobBars, SEEN_UP_TO, workedMs, type JobBar } from "../../lib/github/job-bars";
import type { Github } from "../../model/github/use-github";
import { ANSWER_IN } from "./answer-in";
import { CHECK_WORD, CheckGlyph } from "./CheckGlyph";
import { useNoAnswerWords } from "./NoAnswer";
import { OnGithub } from "./OnGithub";
import { useCost, useLength, useMoment, useStateWord } from "./use-github-words";

/** The look of a file's box under it. */
export const RUN_BOX = "mx-2 mb-3 overflow-clip rounded-card border border-[color:var(--color-border-soft)] @max-fold/page:mx-[calc(var(--git-edge)-0.75rem)]";

const PRIMARY = "text-[color:var(--color-text-primary)]";
const SECONDARY = "text-[color:var(--color-text-secondary)]";
const TERTIARY = "text-[color:var(--color-text-tertiary)]";
const ASKED_LATE_MS = 200;

/** One CI run of a commit. Unfolding it asks for its jobs once; they stay known after that. */
export function RunBox({ run, github }: { run: CheckRun; github: Github }) {
  const t = useTranslations("atlasGit.github");
  const cost = useCost();
  const stateWord = useStateWord();
  const momentOf = useMoment();
  const lengthOf = useLength();
  const bodyId = useId();
  const isOpen = github.isRunOpen(run);
  const jobs = github.jobsOf(run);
  const { state, githubWord, workflow, startedAt } = run;
  const endedAt = run.endedAt ?? jobs?.endedAt ?? null;
  const when = startedAt === null ? null : endedAt === null ? t("run.started", { when: momentOf(startedAt) }) : lengthOf(Date.parse(endedAt) - Date.parse(startedAt));
  return (
    <section data-testid="git-run" data-run={run.id} data-state={state} aria-label={workflow} className={RUN_BOX}>
      <div className={cn("relative flex h-9 items-center gap-2.5 pr-3 pl-2.5 text-body", GIT_LIST_GROUND)}>
        <RowButton
          data-testid="git-run-fold"
          aria-label={`${workflow}, ${stateWord(state, githubWord)}`}
          aria-expanded={isOpen}
          aria-controls={isOpen ? bodyId : undefined}
          title={isOpen || jobs !== null || github.limitedUntil !== null ? undefined : cost}
          onClick={() => (isOpen ? github.foldRun(run) : github.openRun(run))}
          className="absolute inset-0 rounded-[inherit]"
        />
        <span className="pointer-events-none relative flex min-w-0 flex-1 items-center gap-2.5">
          <ChevronRight aria-hidden size={ICON_SIZE.sm} className={cn("shrink-0 transition-transform", TERTIARY, isOpen && "rotate-90")} />
          <CheckGlyph state={markOf(state)} size={ICON_SIZE.lg} />
          <span className="flex min-w-0 flex-1 items-center gap-2.5">
            <span title={workflow} className={cn("truncate font-[var(--font-weight-emphasis)]", PRIMARY)}>{workflow}</span>
            {state === "passed" ? null : <span className={cn("shrink-0", CHECK_WORD[markOf(state)])}>{stateWord(state, githubWord)}</span>}
          </span>
          {when === null ? null : <span className={cn("shrink-0 text-label tabular-nums", TERTIARY)}>{when}</span>}
        </span>
        {run.url === null ? null : <span className="relative -mr-0.5 flex"><OnGithub href={run.url} label={t("openOnGitHub")} /></span>}
      </div>
      {isOpen ? <div id={bodyId}>{jobs === null ? <NoJobs run={run} github={github} /> : <Jobs key={jobs.askedAt} run={run} jobs={jobs} github={github} />}</div> : null}
    </section>
  );
}

/** Unfolded, and its jobs are not known: they are asked for, could not be, or are out of date. */
function NoJobs({ run, github }: { run: CheckRun; github: Github }) {
  const t = useTranslations("atlasGit.github");
  const cost = useCost();
  const momentOf = useMoment();
  const wordsOf = useNoAnswerWords();
  const subject = `run:${run.id}` as const;
  const isAsking = github.isAsking(subject);
  const isLate = useDelayedVisible(isAsking, ASKED_LATE_MS);
  const failure = github.failures.get(subject);
  const why = github.limitedUntil !== null ? t("limit.title", { time: momentOf(github.limitedUntil) }) : failure === undefined ? null : wordsOf(failure, github.repository ?? "").title;
  return (
    <div className={cn("flex min-h-13 items-center gap-3 py-2 pr-3 pl-9.5 text-body", SECONDARY)}>
      {isAsking ? (
        <p role="status" data-testid="git-run-asking">{isLate ? t("asking") : null}</p>
      ) : (
        <>
          {why === null ? null : <p role="alert" className="min-w-0 flex-1 text-pretty">{why}</p>}
          {github.limitedUntil !== null ? null : (
            <Tooltip content={cost}>
              <Button size="xs" variant="outline" data-testid="git-run-ask" onClick={() => void github.askRun(run)}>{t(why === null ? "ask" : "askAgain")}</Button>
            </Tooltip>
          )}
        </>
      )}
    </div>
  );
}

const JOB_ROW = "grid h-8 grid-cols-[16px_minmax(0,230px)_minmax(80px,1fr)_62px] items-center gap-x-2.5 text-body";

function Jobs({ run, jobs, github }: { run: CheckRun; jobs: GithubRunJobs; github: Github }) {
  const t = useTranslations("atlasGit.github");
  const cost = useCost();
  const momentOf = useMoment();
  const [isUnfolded, setUnfolded] = useState(false);
  const { shown, folded } = foldPassed(jobs.jobs, isUnfolded);
  const barOf = jobBars(jobs);
  const isGoing = jobs.endedAt === null;
  const after = shown.findIndex(({ state }) => state === "queued" || state === "unrecognized" || state === "skipped");
  const foldedAt = after === -1 ? shown.length : after;
  const fold = folded.length === 0 ? null : (
    <li>
      <RowButton data-testid="git-jobs-passed" aria-expanded={false} onClick={() => setUnfolded(true)} className={cn("h-8 rounded-chip py-0 pr-0 pl-6.5 text-body", TERTIARY)}>
        {t("job.passed", { count: folded.length })}
      </RowButton>
    </li>
  );
  return (
    <div data-testid="git-run-jobs" className={cn("pt-2 pr-3 pb-2.5 pl-9.5", ANSWER_IN)}>
      {isGoing ? (
        <div className={cn("mb-1 flex min-h-7 items-center justify-end gap-2.5 text-label", TERTIARY)}>
          <p data-testid="git-run-seen">{t("runs.seen", { time: momentOf(jobs.askedAt) })}</p>
          {github.limitedUntil !== null ? null : (
            <Tooltip content={cost}>
              <Button size="xs" variant="outline" data-testid="git-run-ask-again" busy={github.isAsking(`run:${run.id}`)} busyLabel={t("asking")} onClick={() => void github.askRun(run, true)}>{t("askAgain")}</Button>
            </Tooltip>
          )}
        </div>
      ) : null}
      <RunFailure run={run} github={github} />
      <ul>
        {shown.map((job, index) => (
          <Fragment key={`${job.name} ${index}`}>
            {index === foldedAt ? fold : null}
            <JobRow job={job} bar={barOf(job)} askedAt={jobs.askedAt} isGoing={isGoing} href={job.url ?? run.url} />
          </Fragment>
        ))}
        {foldedAt === shown.length ? fold : null}
      </ul>
    </div>
  );
}

/** Asking again failed: what was seen before stays under it. */
function RunFailure({ run, github }: { run: CheckRun; github: Github }) {
  const wordsOf = useNoAnswerWords();
  const failure = github.failures.get(`run:${run.id}`);
  if (failure === undefined) return null;
  const { title, body } = wordsOf(failure, github.repository ?? "");
  return <p role="alert" className={cn("pb-2 text-body text-pretty", SECONDARY)}>{title ?? body}</p>;
}

const isQuiet = ({ state }: CheckJob) => state !== "failed" && state !== "waiting" && state !== "running";

function JobRow({ job, bar, askedAt, isGoing, href }: { job: CheckJob; bar: JobBar; askedAt: string; isGoing: boolean; href: string | null }) {
  const stateWord = useStateWord();
  const lengthOf = useLength();
  const worked = workedMs(job, askedAt);
  const word = stateWord(job.state, job.githubWord);
  const beside = worked === null ? word : lengthOf(worked);
  return (
    <li data-testid="git-job" data-state={job.state}>
      <div className={JOB_ROW}>
        <span title={word} className="flex"><CheckGlyph state={markOf(job.state)} size={ICON_SIZE.lg} /><span className="sr-only">{word}</span></span>
        <span title={job.name} className={cn("truncate", isQuiet(job) ? SECONDARY : cn(PRIMARY, "font-[var(--font-weight-emphasis)]"))}>{job.name}</span>
        <JobTrack bar={bar} isRunning={job.state === "running"} isGoing={isGoing} />
        <span title={beside} className={cn("text-right text-label whitespace-nowrap tabular-nums", SECONDARY)}>{beside}</span>
      </div>
      {isQuiet(job) ? null : <JobStop job={job} href={href} />}
    </li>
  );
}

const spanOf = ({ from, to }: { from: number; to: number }) => ({ left: `${from}%`, width: `${to - from}%` });

function JobTrack({ bar: { wait, work, failedFrom }, isRunning, isGoing }: { bar: JobBar; isRunning: boolean; isGoing: boolean }) {
  return (
    <span aria-hidden data-testid="git-job-track" className="relative h-5 forced-color-adjust-none">
      {wait === null ? null : <span className="absolute top-[9.5px] h-px bg-[color:var(--color-text-quaternary)]" style={spanOf(wait)} />}
      {work === null ? null : <span className={cn("absolute top-1.5 h-2", isRunning ? "rounded-l-micro bg-[color:var(--color-text-secondary)] opacity-90" : "rounded-micro bg-[color:var(--color-text-quaternary)] opacity-60")} style={spanOf(work)} />}
      {work === null || failedFrom === null ? null : <span className={cn("absolute top-1.5 h-2 rounded-r-micro bg-[color:var(--color-danger-text)]", failedFrom <= work.from && "rounded-l-micro")} style={spanOf({ from: failedFrom, to: work.to })} />}
      {isGoing ? <span className="absolute inset-y-0 w-px bg-[color:var(--color-text-secondary)]" style={{ left: `${SEEN_UP_TO}%` }} /> : null}
    </span>
  );
}

/** GitHub names a step without a name of its own by its command. */
const COMMAND = /^Run /;

/** Where the job stands or fell. Its log is on GitHub, which shows it to those who signed in there. */
function JobStop({ job: { state, step, steps }, href }: { job: CheckJob; href: string | null }) {
  const t = useTranslations("atlasGit.github");
  if (step === null && state !== "waiting" && (state === "running" || href === null)) return null;
  const isCommand = step !== null && COMMAND.test(step.name);
  const says = state === "waiting" ? t("job.waits") : step === null ? null : t(state === "failed" ? "job.failedAt" : "job.runningAt", { at: step.number, total: steps });
  return (
    <div data-testid="git-job-stop" className="mb-1.5 ml-6.5 flex items-center gap-4 rounded-chip bg-[color:var(--color-overlay-1)] px-3 py-2 text-body">
      <div className="min-w-0 flex-1">
        {says === null ? null : <p className={cn("text-pretty", state === "failed" ? "text-[color:var(--color-danger-text)]" : state === "waiting" ? "text-[color:var(--color-status-warning)]" : cn("text-label", TERTIARY))}>{says}</p>}
        {step === null || state === "waiting" ? null : (
          <p title={step.name} className={cn("mt-0.5 truncate", PRIMARY, isCommand ? "font-mono" : "font-[var(--font-weight-emphasis)]")}>{step.name.replace(COMMAND, "")}</p>
        )}
      </div>
      {state === "running" || href === null ? null : <OnGithub href={href}>{t(state === "waiting" ? "openOnGitHub" : "openLog")}</OnGithub>}
    </div>
  );
}
