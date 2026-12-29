import { useCallback, useId, useMemo, useState, type ComponentProps } from "react";
import { createPortal, flushSync } from "react-dom";
import { useTranslations } from "use-intl";

import type { BranchChecks } from "@/shared/contract/git-history";
import { cn } from "@/shared/lib/cn";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { FOLDED_AWAY, useFoldedList } from "@/shared/lib/navigation/use-folded-list";
import { useKeptScroll } from "@/shared/lib/navigation/use-kept-scroll";
import { Button } from "@/shared/ui";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import { PageListButton } from "@/shared/ui/layout/page-list-button";
import { gitListColumn } from "@/shared/ui/surfaces/git-list-column";

import { asksOnOpen } from "../../lib/github/check-states";
import { SLIM_UNDER } from "../../lib/github/line-layout";
import type { LaneInk } from "../../lib/tree/inks";
import type { Github } from "../../model/github/use-github";
import { NONE_MEANWHILE, useOpenedCommit, type NameCommit } from "../../model/use-opened-commit";
import { HEAD_NAME, useIsSideFolded } from "../HeadLine";
import { CommitPane } from "../pane/CommitPane";
import { readingPlace } from "../pane/reading-place";
import { LIST_ALONE, LIST_AND_PAGE, LIST_END } from "../section-class";
import { BranchCheckRows, rowKey } from "./BranchCheckRows";
import { CommitElsewhere } from "./CommitElsewhere";
import { MainLine } from "./MainLine";
import { GithubLead, NoAnswerStrip, standingFailure, useNoAnswerWords } from "./NoAnswer";
import { OnGithub } from "./OnGithub";
import { useBoxWidth } from "./use-box-width";
import { useCost, useMoment, useQuestionsLeft } from "./use-github-words";

/** So few questions left are worth a sentence. */
const FEW_LEFT = 10;

/**
 * What GitHub knows of the person's own commits: which of the default branch passed, how far each environment
 * is, and one row a branch. It asks nothing by itself.
 */
export function GithubView({ vaultPath, github, inks, commit: named, nameCommit, listSeat }: {
  vaultPath: string;
  github: Github;
  inks: ReadonlyMap<string, LaneInk>;
  /** The commit the address names. */
  commit: string | null;
  nameCommit: NameCommit;
  listSeat: HTMLElement | null;
}) {
  const t = useTranslations("atlasGit.github");
  const cost = useCost();
  const momentOf = useMoment();
  const wordsOf = useNoAnswerWords();
  const { place, repository } = github;
  const answer = place?.answer ?? null;
  const [opened, setOpened] = useOpenedCommit(vaultPath, "github", named, nameCommit, () => {});
  const commitShown = opened?.hash ?? null;
  const isSideFolded = useIsSideFolded();
  const [columnRef, columnWidth] = useBoxWidth<HTMLDivElement>();
  const isSlim = columnWidth < SLIM_UNDER;
  const keptScroll = useKeptScroll(`${vaultPath}:git-github-list`);
  const list = useFoldedList(commitShown !== null, "[data-row-index], [data-mark-index]");
  const listId = useId();

  /** Which row was pressed: two branches can stand on one commit. */
  const [pressed, setPressed] = useState<string | null>(null);
  const rowOpen = useMemo(() => {
    const standing = answer?.branches.filter(({ hash }) => hash === commitShown) ?? [];
    return standing.find((branch) => rowKey(branch) === pressed) ?? (pressed === null ? standing[0] : undefined) ?? null;
  }, [answer, commitShown, pressed]);
  const open = useCallback(
    (hash: string) => {
      readingPlace(vaultPath, hash).forget();
      setOpened({ hash, changedMeanwhile: NONE_MEANWHILE });
    },
    [vaultPath, setOpened],
  );
  const gravestRunOf = ({ hash, state }: BranchChecks) => answer?.commits[hash]?.runs.find((run) => run.state === state) ?? null;
  const openRow = (branch: BranchChecks) => {
    setPressed(rowKey(branch));
    open(branch.hash);
    const run = asksOnOpen(branch.state) ? gravestRunOf(branch) : null;
    if (run !== null) github.openRun(run);
  };
  const openMark = (hash: string) => {
    setPressed("");
    open(hash);
  };
  const costOf = (branch: BranchChecks) => {
    const run = asksOnOpen(branch.state) && github.limitedUntil === null ? gravestRunOf(branch) : null;
    return run !== null && github.jobsOf(run) === null ? cost : undefined;
  };

  const intent = useFocusIntent();
  const close = () => {
    if (commitShown === null) return;
    const row = rowOpen === null ? null : rowKey(rowOpen);
    flushSync(() => setOpened(null));
    const column = columnRef.current;
    intent.focus(
      () =>
        (row === null ? null : column?.querySelector<HTMLElement>(`[data-branch-checks="${CSS.escape(row)}"] [data-row-index]`)) ??
        column?.querySelector<HTMLElement>(`[data-mark-index][data-commit="${commitShown}"]`) ??
        column?.querySelector<HTMLElement>("[data-row-index], [data-mark-index]") ??
        null,
      { preventScroll: true },
    );
  };

  const failure = standingFailure(github);
  const words = failure === null || repository === null ? null : wordsOf(failure, repository);
  const isAsking = github.isAsking("runs");
  const press = (props: Pick<ComponentProps<typeof Button>, "variant">, label: string) => (
    <Tooltip content={cost}>
      <Button size="sm" {...props} data-testid="git-github-ask" busy={isAsking} busyLabel={t("asking")} onClick={() => void github.askRuns()}>{label}</Button>
    </Tooltip>
  );
  const body = () => {
    if (place === null) return null;
    if (place.origin.kind === "unclear" || place.origin.kind === "other") return <GithubLead title={t("other.title")} body={t("other.body", { host: place.origin.host })} />;
    if (repository === null) return <GithubLead title={t("other.title")} />;
    if (answer !== null) {
      if (answer.branches.length === 0 && Object.keys(answer.commits).length === 0) return <GithubLead title={t("noRuns.title")} />;
      return <BranchCheckRows answer={answer} inks={inks} isSlim={isSlim} opened={rowOpen === null ? null : rowKey(rowOpen)} hintOf={costOf} onOpen={openRow} />;
    }
    if (words !== null && failure !== null)
      return (
        <GithubLead {...words} isAlert>
          {failure.kind === "limited" && failure.resetsAt !== null ? null : press({ variant: "outline" }, t("askAgain"))}
          {failure.kind === "not-found" ? <OnGithub href={`https://github.com/${repository}`}>{t("openOnGitHub")}</OnGithub> : null}
        </GithubLead>
      );
    return <GithubLead title={t("placeLead")} body={t("leaves", { repository })}>{press({ variant: "primary" }, t("ask"))}</GithubLead>;
  };
  /** Without an answer and with a reason why, the line would only stand there unknown. */
  const isLineShown = repository !== null && place?.line != null && place.line.commits.length > 0 && (answer !== null || failure === null || failure.kind === "limited");
  const away = list.isShown ? null : FOLDED_AWAY;
  const elsewhere = rowOpen?.onThisComputer === false ? rowOpen : (answer?.branches.find(({ hash, onThisComputer }) => hash === commitShown && !onThisComputer) ?? null);

  return (
    <section data-testid="git-github" className={LIST_AND_PAGE}>
      {listSeat ? createPortal(<PageListButton list={list} controls={listId} name="commits" count={null} />, listSeat) : null}
      <div
        ref={columnRef}
        id={listId}
        data-git-list=""
        onClickCapture={list.onClickCapture}
        className={cn("@container/list", gitListColumn(isSideFolded), commitShown === null && LIST_ALONE, list.isShown ? "@max-fold/page:min-h-0 @max-fold/page:flex-1 @max-fold/page:pr-[calc(var(--git-edge)-var(--area-gap))]" : "@max-fold/page:mb-0 @max-fold/page:px-0")}
      >
        <div
          ref={keptScroll}
          data-testid="git-column"
          onKeyDown={(event) => {
            if (event.key === "Escape") close();
          }}
          className={cn("relative -ml-(--git-row-out) min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain pl-(--git-row-out) [scrollbar-width:none]", away)}
        >
          <header className={cn("flex h-18 items-center gap-3 pt-3.5 pb-3", LIST_END)}>
            <div className="min-w-0 flex-1">
              <h2 className={cn("truncate", HEAD_NAME)}>{repository ?? t("place")}</h2>
              {answer === null ? null : <AskedAt when={momentOf(answer.askedAt)} />}
            </div>
            {answer === null || github.limitedUntil !== null ? null : press({ variant: "outline" }, t("askAgain"))}
          </header>
          {answer !== null && words !== null ? <NoAnswerStrip {...words} /> : null}
          {isLineShown ? <MainLine line={place.line!} github={github} isSlim={isSlim} opened={commitShown} onOpen={openMark} /> : null}
          {body()}
          <Told github={github} />
        </div>
      </div>
      {commitShown === null ? null : (
        <div className={cn("git-fade-in flex min-w-0 flex-1 @max-fold/page:min-h-0", list.isShown && FOLDED_AWAY)}>
          {elsewhere !== null ? (
            <CommitElsewhere branch={elsewhere} onClose={close} />
          ) : (
            <CommitPane vaultPath={vaultPath} hash={commitShown} changedMeanwhile={NONE_MEANWHILE} takesBack={false} onOpen={open} onEscape={close} onClose={close} onGone={() => setOpened(null, { replace: true })} />
          )}
        </div>
      )}
    </section>
  );
}

function AskedAt({ when }: { when: string }) {
  const t = useTranslations("atlasGit.github");
  const left = useQuestionsLeft();
  const says = left !== null && left.left <= FEW_LEFT ? `${t("asked", { when })}. ${t("fewLeft", left)}` : t("asked", { when });
  return <p title={says} data-testid="git-github-asked" className="mt-0.5 truncate text-body text-[color:var(--color-text-tertiary)]">{says}</p>;
}

/** An answer is told once, as it comes in. */
function Told({ github: { place, arrivedAt } }: { github: Github }) {
  const t = useTranslations("atlasGit.github");
  const momentOf = useMoment();
  const answer = place?.answer ?? null;
  const counts = answer === null ? [] : (["waiting", "failed", "running"] as const).filter((state) => answer.counts[state] > 0).map((state) => `${answer.counts[state]} ${t(`state.${state}`)}`);
  return <p role="status" data-testid="git-github-told" className="sr-only">{answer !== null && arrivedAt === answer.askedAt ? [t("asked", { when: momentOf(answer.askedAt) }), ...counts].join(", ") : null}</p>;
}
