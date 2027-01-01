import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useTranslations } from "use-intl";

import type { GithubLine } from "@/shared/contract/git-history";
import { cn } from "@/shared/lib/cn";
import { Button } from "@/shared/ui";
import { Tooltip } from "@/shared/ui/hints/tooltip";

import { byPlaceOnLine, markOfCommit } from "../../lib/github/check-states";
import { commitsOnLine, firstOfDays } from "../../lib/github/line-layout";
import { useNews, type Github } from "../../model/github/use-github";
import { useDayWords } from "../history/use-day-words";
import { ANSWER_IN } from "./answer-in";
import { CheckGlyph } from "./CheckGlyph";
import { DeploymentFlags } from "./DeploymentFlags";
import { OnGithub } from "./OnGithub";
import { useBoxWidth } from "./use-box-width";
import { useCost, useMoment, useStateWord } from "./use-github-words";

const TRACK_HEIGHT = 24;
const MIDDLE = TRACK_HEIGHT / 2;
/** The marks are part of the drawing, so their size is one of its measures. */
const MARK = { wide: 20, slim: 16, none: 10, unknown: 14.4 } as const;
const CLEAR = 2;

/** The newest commits of the default branch, the newest at the right, and on them what GitHub answered and how far it is deployed. */
export function MainLine({ line, github, isSlim, opened, onOpen }: {
  line: GithubLine;
  github: Github;
  isSlim: boolean;
  /** The commit open beside it. */
  opened: string | null;
  onOpen: (hash: string) => void;
}) {
  const t = useTranslations("atlasGit.github");
  const dayWords = useDayWords();
  const momentOf = useMoment();
  const stateWord = useStateWord();
  const cost = useCost();
  const answer = github.place?.answer ?? null;
  const deployments = github.place?.deployments ?? null;
  const [boxRef, room] = useBoxWidth<HTMLDivElement>();
  const count = commitsOnLine(room, isSlim, line.commits.length);
  const commits = useMemo(() => line.commits.slice(0, count).reverse(), [line.commits, count]);
  const step = count === 0 ? 0 : room / count;
  const marks = commits.map((commit) => ({ ...commit, ...markOfCommit(answer, commit.hash) }));
  const news = useNews(answer?.askedAt ?? null, new Map(marks.map(({ hash, state }) => [hash, state])));

  const newFlags = useNews(deployments?.askedAt ?? null, new Map(deployments?.environments.map(({ name, hash }) => [name, hash])));

  const days = commits.map(({ at }) => dayWords(at).text);
  const listRef = useRef<HTMLUListElement>(null);
  const [stop, setStop] = useState<string | null>(null);
  const stopAt = commits.findIndex(({ hash }) => hash === (stop ?? opened));
  const lastStop = stopAt === -1 ? commits.length - 1 : stopAt;
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const to = { ArrowLeft: lastStop - 1, ArrowRight: lastStop + 1, Home: 0, End: commits.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    listRef.current?.querySelector<HTMLElement>(`[data-mark-index="${Math.min(commits.length - 1, Math.max(0, to))}"]`)?.focus();
  };

  return (
    <section data-testid="git-github-line" aria-label={t("line.title", { count, branch: line.branch })} className="mr-2.5 -ml-(--git-row-out) rounded-card bg-[color:var(--color-canvas)] pt-3 pr-4 pb-3.5 pl-[calc(var(--git-row-out)+0.125rem)]">
      <div className="flex min-h-7 items-center gap-3">
        <h3 className="min-w-0 flex-1 truncate text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t("line.title", { count, branch: line.branch })}</h3>
        {answer === null ? null : deployments === null ? (
          github.limitedUntil !== null || github.isFollowed ? null : (
            <Tooltip content={cost}>
              <Button size="xs" variant="outline" data-testid="git-github-ask-deployments" busy={github.isAsking("deployments")} busyLabel={t("asking")} onClick={() => void github.askDeployments()}>
                {t("deploy.ask")}
              </Button>
            </Tooltip>
          )
        ) : deployments.environments.length === 0 && !deployments.isCut ? (
          <span className="shrink-0 text-body text-[color:var(--color-text-tertiary)]">{t("deploy.none")}</span>
        ) : null}
      </div>
      <div ref={boxRef}>
        {room === 0 ? null : (
          <>
            <div aria-hidden className="relative mt-2.5 h-5 text-label text-[color:var(--color-text-tertiary)]">
              {firstOfDays(days).map((index) => <span key={index} className="absolute whitespace-nowrap" style={{ left: index * step + (step - (isSlim ? MARK.slim : MARK.wide)) / 2 }}>{days[index]}</span>)}
            </div>
            <div className="relative -mt-0.5">
              <svg aria-hidden width={room} height={TRACK_HEIGHT} className="block overflow-visible">
                <line x1={step / 2} x2={room - step / 2} y1={MIDDLE} y2={MIDDLE} strokeWidth={2} className="stroke-[color:var(--color-text-quaternary)] opacity-55" />
                {marks.map(({ hash, state }, index) => {
                  const size = state === "none" || state === "unknown" ? MARK[state] : isSlim ? MARK.slim : MARK.wide;
                  const middle = (index + 0.5) * step;
                  const clear = state === "unknown" ? 0 : size / 2 + (state === "none" ? 0 : CLEAR);
                  return (
                    <g key={`${hash} ${state}`} className={cn(news.has(hash) && ANSWER_IN)}>
                      {clear === 0 ? null : <circle cx={middle} cy={MIDDLE} r={clear} className="fill-[color:var(--color-canvas)]" />}
                      {state === "none" ? (
                        <circle cx={middle} cy={MIDDLE} r={size / 2 - 1} fill="none" strokeWidth={2} className="stroke-[color:var(--color-text-quaternary)]" />
                      ) : (
                        <CheckGlyph state={state} size={size} x={middle - size / 2} y={MIDDLE - size / 2} />
                      )}
                      {hash === opened ? <circle cx={middle} cy={MIDDLE} r={size / 2 + CLEAR + 1} fill="none" strokeWidth={2} className="stroke-[color:var(--color-text-primary)]" /> : null}
                    </g>
                  );
                })}
              </svg>
              <ul ref={listRef} onKeyDown={onKeyDown} className="absolute inset-0 flex">
                {marks.map(({ hash, title, at, state, checks }, index) => {
                  const word = state === "unknown" ? t(answer === null ? "line.unknown" : "line.notKnown") : checks === null ? t("line.noRun") : stateWord(checks.state, checks.githubWord);
                  const says = t("line.commit", { title, state: word, when: momentOf(at) });
                  return (
                    <li key={hash} style={{ width: step }} className="h-full shrink-0">
                      <button
                        type="button"
                        title={says}
                        aria-label={says}
                        aria-current={hash === opened ? "true" : undefined}
                        data-testid="git-github-mark"
                        data-mark-index={index}
                        data-commit={hash}
                        data-state={state}
                        tabIndex={index === lastStop ? 0 : -1}
                        onFocus={() => setStop(hash)}
                        onClick={() => onOpen(hash)}
                        className="block size-full rounded-chip focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
                      />
                    </li>
                  );
                })}
              </ul>
            </div>
            {deployments === null || deployments.environments.length === 0 ? null : (
              <DeploymentFlags key={Math.round(room)} environments={byPlaceOnLine(deployments.environments)} news={newFlags} branch={line.branch} count={count} step={step} />
            )}
          </>
        )}
      </div>
      {deployments !== null && (deployments.more > 0 || deployments.isCut) && github.repository !== null ? (
        <p className="mt-1.5"><OnGithub href={`https://github.com/${github.repository}/deployments`}>{deployments.more === 0 ? t("openOnGitHub") : t(deployments.isCut ? "deploy.moreAtLeast" : "deploy.more", { count: deployments.more })}</OnGithub></p>
      ) : null}
    </section>
  );
}
