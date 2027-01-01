import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslations } from "use-intl";

import type { CheckJob, CheckRun, GithubRunJobs } from "@/shared/contract/git-history";
import { cn } from "@/shared/lib/cn";
import { useDelayedVisible } from "@/shared/lib/render-timing/use-presence";
import { Button, RowButton } from "@/shared/ui";
import { buttonVariants } from "@/shared/ui/controls/button";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import { GIT_LIST_GROUND } from "@/shared/ui/tokens/git-frame";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { asksOnOpen, countsOfStates, markOf } from "../../lib/github/check-states";
import type { Github } from "../../model/github/use-github";
import { ANSWER_IN } from "./answer-in";
import { CHECK_WORD, CheckGlyph } from "./CheckGlyph";
import { useNoAnswerWords } from "./NoAnswer";
import { OnGithub } from "./OnGithub";
import { useCost, useLength, useMoment, useStateWord } from "./use-github-words";

/** The look of a file's box under it. */
export const RUN_BOX = "mx-2 mb-2 overflow-clip rounded-card border border-[color:var(--color-border-soft)] @max-fold/page:mx-[calc(var(--git-edge)-0.75rem)]";
export const RUN_ROW = cn("relative flex h-10 items-center gap-2.5 px-3.5 text-body whitespace-nowrap", GIT_LIST_GROUND);

const PRIMARY = "text-[color:var(--color-text-primary)]";
const SECONDARY = "text-[color:var(--color-text-secondary)]";
const EMPHASIS = "font-[var(--font-weight-emphasis)]";
const ASKED_LATE_MS = 200;
const MINUTE_MS = 60_000;

/** What passed asks for no eye, and what failed or waits has its own ink. */
const wordInk = (state: CheckRun["state"]) => (state === "running" || state === "queued" ? PRIMARY : CHECK_WORD[markOf(state)]);

/** One CI run of a commit. One that failed, waits or goes on stands open from the start; its jobs are asked for by a press alone. */
export function RunBox({ run, seenAt, github }: { run: CheckRun; /** When GitHub told of it. */ seenAt: string; github: Github }) {
  const t = useTranslations("atlasGit.github");
  const cost = useCost();
  const stateWord = useStateWord();
  const momentOf = useMoment();
  const lengthOf = useLength();
  const bodyId = useId();
  const [pressed, setPressed] = useState<boolean | null>(null);
  const { state, githubWord, workflow, startedAt } = run;
  const isUrgent = asksOnOpen(state);
  const isOpen = pressed ?? (isUrgent || github.isRunOpen(run));
  const jobs = github.jobsOf(run);
  const endedAt = run.endedAt ?? jobs?.endedAt ?? null;
  const lengthMs = startedAt === null ? null : Date.parse(endedAt ?? jobs?.askedAt ?? seenAt) - Date.parse(startedAt);
  const when = () => {
    if (lengthMs === null) return null;
    // Whole minutes: it stands still, so a second would be wrong a moment later.
    if (endedAt === null) return t("run.going", { length: lengthOf(lengthMs, lengthMs >= MINUTE_MS) });
    return state === "failed" ? momentOf(endedAt) : lengthOf(lengthMs);
  };
  const press = () => {
    setPressed(!isOpen);
    if (isOpen) github.foldRun(run);
    else github.openRun(run);
  };
  const at = when();
  const culprit = jobs?.jobs.find((job) => job.state === state)?.url ?? run.url;
  return (
    <section data-testid="git-run" data-run={run.id} data-state={state} aria-label={workflow} className={RUN_BOX}>
      <div className={RUN_ROW}>
        <RowButton
          data-testid="git-run-fold"
          aria-label={`${workflow}, ${stateWord(state, githubWord)}`}
          aria-expanded={isOpen}
          aria-controls={isOpen ? bodyId : undefined}
          title={isOpen || jobs !== null || github.limitedUntil !== null ? undefined : cost}
          onClick={press}
          className="absolute inset-0 rounded-[inherit]"
        />
        <span className="pointer-events-none relative flex min-w-0 flex-1 items-center gap-2.5">
          <CheckGlyph state={markOf(state)} size={ICON_SIZE.lg} />
          <span title={workflow} className={cn("min-w-0 truncate", PRIMARY, EMPHASIS)}>{workflow}</span>
          {state === "passed" ? null : <span className={cn("shrink-0", wordInk(state))}>{stateWord(state, githubWord)}</span>}
          {at === null ? null : <span className={cn("ml-auto shrink-0 pl-2 tabular-nums", SECONDARY)}>{at}</span>}
        </span>
        {(state === "failed" || state === "waiting") && culprit !== null ? (
          <a href={culprit} target="_blank" rel="noreferrer" title={culprit} className={cn(buttonVariants({ variant: "outline", size: "xs" }), "relative shrink-0")}>
            {t(state === "failed" ? "openLog" : "openOnGitHub")}
          </a>
        ) : run.url === null ? null : <span className="relative -mx-1 flex"><OnGithub href={run.url} label={t("openOnGitHub")} /></span>}
        {isUrgent ? null : <ChevronDown aria-hidden size={ICON_SIZE.sm} className={cn("pointer-events-none relative shrink-0 transition-transform", SECONDARY, isOpen && "rotate-180")} />}
      </div>
      {isOpen ? <div id={bodyId} className={GIT_LIST_GROUND}>{jobs === null ? <NoJobs run={run} github={github} /> : <Jobs run={run} jobs={jobs} github={github} />}</div> : null}
    </section>
  );
}

/** Unfolded, and its jobs are not known: nobody asked for them yet, they are asked for, could not be, or are out of date. */
function NoJobs({ run, github }: { run: CheckRun; github: Github }) {
  const t = useTranslations("atlasGit.github");
  const cost = useCost();
  const momentOf = useMoment();
  const wordsOf = useNoAnswerWords();
  const subject = `run:${run.id}` as const;
  const isAsking = github.isAsking(subject);
  const isLate = useDelayedVisible(isAsking, ASKED_LATE_MS);
  const failure = github.failures.get(subject);
  const why = github.limitedUntil !== null ? t("limit.title", { time: momentOf(github.limitedUntil) }) : failure === undefined ? null : wordsOf(failure, github.repository ?? "", github.isFollowed).title;
  return (
    <div className={cn("flex min-h-10 items-center gap-3 pr-3 pb-2 pl-10 text-body", SECONDARY)}>
      {isAsking ? (
        <p role="status" data-testid="git-run-asking">{isLate ? t("asking") : null}</p>
      ) : (
        <>
          {why === null ? null : <p role="alert" className="min-w-0 flex-1 text-pretty">{why}</p>}
          {github.limitedUntil !== null ? null : (
            <Tooltip content={cost}>
              <Button size="xs" variant="outline" data-testid="git-run-ask" onClick={() => github.openRun(run)}>{t(run.state === "failed" ? "runs.askFailed" : "runs.askGoing")}</Button>
            </Tooltip>
          )}
        </>
      )}
    </div>
  );
}

/** The jobs that failed, wait or go on, each with how far it came, and the others as a count. */
function Jobs({ run, jobs, github }: { run: CheckRun; jobs: GithubRunJobs; github: Github }) {
  const t = useTranslations("atlasGit.github");
  const cost = useCost();
  const momentOf = useMoment();
  const told = jobs.jobs.filter(({ state }) => asksOnOpen(state));
  const others = countsOfStates(jobs.jobs.filter(({ state }) => !asksOnOpen(state)));
  const says = others.map(([state, count], index) => t(index === 0 ? "job.count" : "job.countMore", { state, count })).join(t("job.between"));
  /** Where the switch is on, Atlas looks again by itself. */
  const mayAskAgain = jobs.endedAt === null && !github.isFollowed;
  return (
    <div data-testid="git-run-jobs" className={cn("pr-3.5 pb-3 pl-10 text-body", ANSWER_IN)}>
      <RunFailure run={run} github={github} />
      {told.length === 0 ? null : (
        <ul className="mb-1.5 flex flex-col gap-1.5">
          {told.map((job, index) => <JobRow key={`${job.name} ${index}`} job={job} />)}
        </ul>
      )}
      {says === "" && !mayAskAgain ? null : (
        <div className={cn("flex min-h-6 items-center gap-2.5", SECONDARY)}>
          <p data-testid="git-run-others" className="min-w-0 flex-1 text-pretty">{says}</p>
          {mayAskAgain ? (
            <>
              <p data-testid="git-run-seen" className="shrink-0">{t("runs.seen", { time: momentOf(jobs.askedAt) })}</p>
              {github.limitedUntil !== null ? null : (
                <Tooltip content={cost}>
                  <Button size="xs" variant="outline" data-testid="git-run-ask-again" busy={github.isAsking(`run:${run.id}`)} busyLabel={t("asking")} onClick={() => void github.askRun(run, true)}>{t("askAgain")}</Button>
                </Tooltip>
              )}
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}

/** Asking again failed: what was seen before stays under it. */
function RunFailure({ run, github }: { run: CheckRun; github: Github }) {
  const wordsOf = useNoAnswerWords();
  const failure = github.failures.get(`run:${run.id}`);
  if (failure === undefined) return null;
  const { title, body } = wordsOf(failure, github.repository ?? "", github.isFollowed);
  return <p role="alert" className={cn("pb-2 text-body text-pretty", SECONDARY)}>{title ?? body}</p>;
}

/** Where the job stands or fell. Its log is on GitHub, which shows it to those who signed in there. */
function JobRow({ job: { name, state, githubWord, step, steps } }: { job: CheckJob }) {
  const t = useTranslations("atlasGit.github");
  const stateWord = useStateWord();
  const where = () => {
    if (state === "waiting") return t("job.waits");
    if (step === null) return stateWord(state, githubWord);
    return `${t(state === "failed" ? "job.failedAt" : "job.runningAt", { at: step.number, total: steps })}${t("job.between")}${step.name}`;
  };
  const says = where();
  return (
    <li data-testid="git-job" data-state={state}>
      <p className="flex h-7 items-center gap-2.5 whitespace-nowrap">
        <span title={name} className={cn("max-w-1/2 min-w-0 shrink-0 truncate", PRIMARY, EMPHASIS)}>{name}</span>
        <span title={says} className={cn("min-w-0 truncate", SECONDARY)}>{says}</span>
      </p>
      {step === null || state === "waiting" ? null : <StepBar at={step.number} total={steps} hasFailed={state === "failed"} />}
    </li>
  );
}

/** More steps than this are no longer told apart as parts of one bar. */
const MOST_STEPS = 30;

/** The steps of a job: those that are over, the one it stands at, and those that are left. */
function StepBar({ at, total, hasFailed }: { at: number; total: number; hasFailed: boolean }) {
  if (total > MOST_STEPS || total < at) return null;
  return (
    <span aria-hidden data-testid="git-job-steps" className="flex h-2 gap-1 forced-color-adjust-none">
      {Array.from({ length: total }, (_, index) => index + 1).map((step) => (
        <span
          key={step}
          data-step={step < at ? "over" : step === at ? "now" : "left"}
          className={cn(
            "flex-1 rounded-micro",
            step < at
              ? "bg-[color:var(--color-text-quaternary)] opacity-45"
              : step > at
                ? "border-[1.5px] border-[color:var(--color-text-quaternary)]"
                : hasFailed
                  ? "bg-[color:var(--color-danger-text)]"
                  : "bg-[color:var(--color-text-primary)]",
          )}
        />
      ))}
    </span>
  );
}
