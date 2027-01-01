import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useTranslations } from "use-intl";

import type { GithubLine } from "@/shared/contract/git-history";
import { cn } from "@/shared/lib/cn";
import { Button } from "@/shared/ui";
import { Tooltip } from "@/shared/ui/hints/tooltip";

import { markOfCommit } from "../../lib/github/check-states";
import { commitsOnLine } from "../../lib/github/line-layout";
import type { Reach } from "../../lib/github/reaches";
import type { LaneInk } from "../../lib/tree/inks";
import { useNews, type Github } from "../../model/github/use-github";
import { BRANCH_INK } from "../branch-ink";
import { ANSWER_IN } from "./answer-in";
import { CheckGlyph } from "./CheckGlyph";
import { DeploymentRows } from "./DeploymentRows";
import { FigureRow } from "./FigureRow";
import { OnGithub } from "./OnGithub";
import { useBoxWidth } from "./use-box-width";
import { useCost, useMoment, useStateWord } from "./use-github-words";

const TRACK_HEIGHT = 44;
const MIDDLE = TRACK_HEIGHT / 2;
/** The marks are part of the drawing, so their size is one of its measures. */
const MARK = { wide: 20, slim: 16 } as const;
const CLEAR = 2;
const DOT_RADIUS = 3;
const PRIMARY = "text-[color:var(--color-text-primary)]";

/** The newest commits of the default branch, the newest at the right, and on them what GitHub answered; under them how far each environment is. */
export function MainLine({ line, ink, github, reaches, isSlim, opened, onOpen, shown, listId, onShow }: {
  line: GithubLine;
  /** Of the branch's line in History. */
  ink: LaneInk;
  github: Github;
  reaches: readonly Reach[];
  isSlim: boolean;
  /** The commit open beside it. */
  opened: string | null;
  onOpen: (hash: string) => void;
  /** The environments whose missing commits are listed in `listId`. */
  shown: string | null;
  listId: string;
  onShow: (key: string | null) => void;
}) {
  const t = useTranslations("atlasGit.github");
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
  const newReaches = useNews(deployments?.askedAt ?? null, new Map(deployments?.environments.map(({ name, hash }) => [name, hash])));
  const wordOf = ({ state, checks }: Pick<(typeof marks)[number], "state" | "checks">) =>
    state === "unknown" ? t(answer === null ? "line.unknown" : "line.notKnown") : checks === null ? t("line.noRun") : stateWord(checks.state, checks.githubWord);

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

  const newest = markOfCommit(answer, line.commits[0]!.hash);
  const standing = () => {
    if (answer === null) return room === 0 ? null : t("line.recent", { count });
    if (newest.state === "passed" || newest.state === "failed" || newest.state === "running") return t(`line.newest.${newest.state}`);
    return t("line.newest.other", { state: wordOf(newest) });
  };
  const standingInk = newest.state === "failed" ? "text-[color:var(--color-danger-text)]" : newest.state === "waiting" ? "text-[color:var(--color-status-warning)]" : undefined;
  const mayAsk = answer !== null && deployments === null && github.limitedUntil === null && !github.isFollowed;
  const hasNone = deployments !== null && deployments.environments.length === 0 && !deployments.isCut;
  return (
    <section data-testid="git-github-line" aria-label={t("line.title", { count, branch: line.branch })} className="mr-2.5 -ml-(--git-row-out) rounded-card bg-[color:var(--color-canvas)] px-2 py-2.5">
      <FigureRow isSlim={isSlim} testId="git-github-newest" name={line.branch} nameInk={ink === "trunk" ? PRIMARY : BRANCH_INK[ink]} says={standing()} saysInk={standingInk}>
        <div ref={boxRef} className="relative h-11">
          {room === 0 ? null : (
            <>
              <svg aria-hidden width={room} height={TRACK_HEIGHT} className="block overflow-visible">
                <line x1={step / 2} x2={room - step / 2} y1={MIDDLE} y2={MIDDLE} strokeWidth={2} className="stroke-[color:var(--color-text-quaternary)] opacity-55" />
                {marks.map(({ hash, state }, index) => {
                  const size = isSlim ? MARK.slim : MARK.wide;
                  const middle = (index + 0.5) * step;
                  const isDot = state === "none" || state === "unknown";
                  return (
                    <g key={`${hash} ${state}`} className={cn(news.has(hash) && ANSWER_IN)}>
                      {isDot ? (
                        <circle cx={middle} cy={MIDDLE} r={DOT_RADIUS} className="fill-[color:var(--color-text-quaternary)]" />
                      ) : (
                        <>
                          <circle cx={middle} cy={MIDDLE} r={size / 2 + CLEAR} className="fill-[color:var(--color-canvas)]" />
                          <CheckGlyph state={state} size={size} x={middle - size / 2} y={MIDDLE - size / 2} />
                        </>
                      )}
                      {hash === opened ? <circle cx={middle} cy={MIDDLE} r={(isDot ? DOT_RADIUS : size / 2) + CLEAR + 1} fill="none" strokeWidth={2} className="stroke-[color:var(--color-text-primary)]" /> : null}
                    </g>
                  );
                })}
              </svg>
              <ul ref={listRef} onKeyDown={onKeyDown} className="absolute inset-0 flex">
                {marks.map(({ hash, title, at, state, checks }, index) => {
                  const says = t("line.commit", { title, state: wordOf({ state, checks }), when: momentOf(at) });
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
            </>
          )}
        </div>
      </FigureRow>
      {room === 0 || reaches.length === 0 ? null : (
        <DeploymentRows reaches={reaches} news={newReaches} branch={line.branch} count={count} step={step} isSlim={isSlim} shown={shown} listId={listId} onShow={onShow} />
      )}
      {mayAsk ? (
        <FigureRow isSlim={isSlim} name={t("deploy.title")} says={null}>
          <Tooltip content={cost}>
            <Button size="sm" variant="outline" className="justify-self-start" data-testid="git-github-ask-deployments" busy={github.isAsking("deployments")} busyLabel={t("asking")} onClick={() => void github.askDeployments()}>
              {t("deploy.ask")}
            </Button>
          </Tooltip>
        </FigureRow>
      ) : hasNone ? <FigureRow isSlim={isSlim} name={t("deploy.title")} says={t("deploy.none")} /> : null}
      {deployments !== null && (deployments.more > 0 || deployments.isCut) && github.repository !== null ? (
        <p className="flex h-9 items-center px-2"><OnGithub href={`https://github.com/${github.repository}/deployments`}>{deployments.more === 0 ? t("openOnGitHub") : t(deployments.isCut ? "deploy.moreAtLeast" : "deploy.more", { count: deployments.more })}</OnGithub></p>
      ) : null}
    </section>
  );
}
