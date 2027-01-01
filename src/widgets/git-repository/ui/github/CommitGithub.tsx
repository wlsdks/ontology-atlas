import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslations } from "use-intl";

import type { CheckRun, DeployedEnvironment } from "@/shared/contract/git-history";
import { cn } from "@/shared/lib/cn";
import { useVisibleClock } from "@/shared/lib/render-timing/use-visible-clock";
import { Button, RowButton } from "@/shared/ui";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import { GIT_HEAD_LINE } from "@/shared/ui/tokens/git-frame";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { ARRIVAL_MARK, markOfCommit } from "../../lib/github/check-states";
import { useGithubAnswer, type Github } from "../../model/github/use-github";
import { useCommitAge } from "../../model/use-commit-age";
import { CHECK_WORD, CheckGlyph } from "./CheckGlyph";
import { RUN_BOX, RUN_ROW, RunBox } from "./RunBox";
import { useNoAnswerWords } from "./NoAnswer";
import { useCost, useMoment } from "./use-github-words";

const MINUTE_MS = 60_000;
const SECONDARY = "text-[color:var(--color-text-secondary)]";
const SECTION = "flex min-h-9 items-center gap-3 px-5 @max-fold/page:px-(--git-edge)";
const SECTION_NAME = "min-w-0 flex-1 truncate text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]";

/** Of one commit, between its words and its files: where it was deployed and what CI made of it. Nothing before GitHub was asked. */
export function CommitGithub({ hash }: { hash: string }) {
  const t = useTranslations("atlasGit.github");
  const github = useGithubAnswer();
  const answer = github?.place?.answer ?? null;
  const environments = github?.place?.deployments?.environments.filter((environment) => environment.hash === hash) ?? [];
  if (github === null || (answer === null && environments.length === 0)) return null;
  const { state, checks } = markOfCommit(answer, hash);
  if (environments.length === 0 && checks === null && state === "unknown") return null;
  return (
    <section data-testid="git-commit-github" className={cn(GIT_HEAD_LINE, "flow-root")}>
      {environments.length === 0 ? null : <Deployments github={github} hash={hash} environments={environments} />}
      {checks !== null ? (
        <>
          <div className={cn(SECTION, "min-h-10")}>
            <h3 className={SECTION_NAME}>{t("runs.title", { count: checks.runs.length })}</h3>
            <CheckedAt askedAt={answer!.askedAt} />
          </div>
          <div className="pb-1.5"><Runs key={hash} runs={checks.runs} seenAt={answer!.askedAt} github={github} /></div>
        </>
      ) : state === "none" ? (
        <p data-testid="git-commit-no-runs" className={cn(SECTION, "text-body text-[color:var(--color-text-secondary)]")}>{t("runs.none")}</p>
      ) : null}
    </section>
  );
}

function CheckedAt({ askedAt }: { askedAt: string }) {
  const t = useTranslations("atlasGit.github.runs");
  const ageOf = useCommitAge();
  const nowMs = useVisibleClock(MINUTE_MS);
  return <span data-testid="git-runs-checked" className={cn("shrink-0 text-body", SECONDARY)}>{nowMs - Date.parse(askedAt) < MINUTE_MS ? t("checkedNow") : t("checked", { when: ageOf(askedAt) })}</span>;
}

/** What needs a person or goes on stands first, as Rust orders them; more than one that passed are one row. */
function Runs({ runs, seenAt, github }: { runs: readonly CheckRun[]; seenAt: string; github: Github }) {
  const t = useTranslations("atlasGit.github.runs");
  const [isUnfolded, setUnfolded] = useState(false);
  const passed = runs.filter(({ state }) => state === "passed");
  const folds = passed.length > 1;
  const names = passed.map(({ workflow }) => workflow).join(", ");
  return (
    <>
      {(folds ? runs.filter(({ state }) => state !== "passed") : runs).map((run) => <RunBox key={run.id} run={run} seenAt={seenAt} github={github} />)}
      {folds ? (
        <div className={RUN_BOX}>
          <div className={RUN_ROW}>
            <RowButton data-testid="git-runs-passed" aria-label={`${t("passed", { count: passed.length })}, ${names}`} aria-expanded={isUnfolded} onClick={() => setUnfolded(!isUnfolded)} className="absolute inset-0 rounded-[inherit]" />
            <span className="pointer-events-none relative flex min-w-0 flex-1 items-center gap-2.5">
              <CheckGlyph state="passed" size={ICON_SIZE.lg} />
              <span className="shrink-0 font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t("passed", { count: passed.length })}</span>
              {isUnfolded ? null : <span className={cn("min-w-0 truncate", SECONDARY)}>{names}</span>}
              <ChevronDown aria-hidden size={ICON_SIZE.sm} className={cn("ml-auto shrink-0 transition-transform", SECONDARY, isUnfolded && "rotate-180")} />
            </span>
          </div>
        </div>
      ) : null}
      {folds && isUnfolded ? passed.map((run) => <RunBox key={run.id} run={run} seenAt={seenAt} github={github} />) : null}
    </>
  );
}

function Deployments({ github, hash, environments }: { github: Github; hash: string; environments: readonly DeployedEnvironment[] }) {
  const t = useTranslations("atlasGit.github");
  const cost = useCost();
  const momentOf = useMoment();
  const wordsOf = useNoAnswerWords();
  const notAsked = environments.filter(({ arrival }) => arrival === null);
  const failure = github.failures.get(`arrival:${hash}`);
  const why = failure === undefined ? null : wordsOf(failure, github.repository ?? "", github.isFollowed);
  return (
    <>
      <div className={cn(SECTION, notAsked.length > 0 && "min-h-10")}>
        <h3 className={SECTION_NAME}>{t("deploy.title")}</h3>
        {notAsked.length === 0 || github.limitedUntil !== null || github.isFollowed ? null : (
          <Tooltip content={cost}>
            <Button size="xs" variant="outline" data-testid="git-github-ask-arrival" busy={github.isAsking(`arrival:${hash}`)} busyLabel={t("asking")} onClick={() => void github.askArrivals(hash, notAsked)}>
              {t("deploy.askState")}
            </Button>
          </Tooltip>
        )}
      </div>
      {why === null ? null : <p role="alert" className="max-w-(--git-measure) px-5 pb-2 text-body text-[color:var(--color-text-secondary)]">{why.title ?? why.body}</p>}
      <ul>
        {environments.map((environment) => {
          const { id, name, arrival, sentAt } = environment;
          const mark = arrival === null ? "unknown" : ARRIVAL_MARK[arrival.state];
          return (
            <li key={id} data-testid="git-commit-environment" className={RUN_BOX}>
              <div className={RUN_ROW}>
                <CheckGlyph state={mark} size={ICON_SIZE.lg} />
                {arrival === null ? (
                  <span className="min-w-0 truncate text-[color:var(--color-text-primary)]">{t("deploy.sent", { environment: name, when: momentOf(sentAt) })}</span>
                ) : (
                  <>
                    <span title={name} className="min-w-0 truncate font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{name}</span>
                    <span className={cn("min-w-0 flex-1 truncate", CHECK_WORD[mark])}>{arrival.state === "unrecognized" ? t("deploy.sent", { environment: name, when: momentOf(sentAt) }) : t(`deploy.${arrival.state}`)}</span>
                    <time dateTime={arrival.at ?? sentAt} className="shrink-0 text-label text-[color:var(--color-text-tertiary)] tabular-nums">{momentOf(arrival.at ?? sentAt)}</time>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
