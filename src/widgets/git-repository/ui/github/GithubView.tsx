import { useCallback, useId, useMemo, useRef, useState, type ComponentProps } from "react";
import { createPortal, flushSync } from "react-dom";
import { useTranslations } from "use-intl";

import type { BranchChecks } from "@/shared/contract/git-history";
import { cn } from "@/shared/lib/cn";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { FOLDED_AWAY, useFoldedList } from "@/shared/lib/navigation/use-folded-list";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { useKeptScroll } from "@/shared/lib/navigation/use-kept-scroll";
import { Button } from "@/shared/ui";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import { PageListButton } from "@/shared/ui/layout/page-list-button";
import { gitListColumn } from "@/shared/ui/surfaces/git-list-column";

import { asksOnOpen } from "../../lib/github/check-states";
import { SLIM_UNDER } from "../../lib/github/line-layout";
import { reachesOf } from "../../lib/github/reaches";
import type { LaneInk } from "../../lib/tree/inks";
import type { Github } from "../../model/github/use-github";
import { NONE_MEANWHILE, useOpenedCommit, type NameCommit } from "../../model/use-opened-commit";
import type { ListHandle } from "../files/use-file-rows";
import { HeadLine } from "../HeadLine";
import { CommitPane } from "../pane/CommitPane";
import { readingPlace } from "../pane/reading-place";
import { useIsSideFolded } from "../PlacesOver";
import { LIST_ALONE, LIST_AND_PAGE, LIST_END } from "../section-class";
import { BranchCheckRows, rowKey } from "./BranchCheckRows";
import { CommitElsewhere } from "./CommitElsewhere";
import { GithubHead } from "./GithubHead";
import { MainLine } from "./MainLine";
import { GithubLead, NoAnswerStrip, standingFailure, useNoAnswerWords } from "./NoAnswer";
import { NotDeployed } from "./NotDeployed";
import { OnGithub } from "./OnGithub";
import { useBoxWidth } from "./use-box-width";
import { useCost, useMoment } from "./use-github-words";

/**
 * What GitHub knows of the person's own commits: which of the default branch passed, how far each environment
 * is and which commits it lacks, and one row a branch. It asks nothing by itself but where the person switched that on.
 */
export function GithubView({ vaultPath, ownName, github, inks, commit: addressed, nameCommit, listSeat }: {
  vaultPath: string;
  /** The name this repository commits with. */
  ownName: string | null;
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
  const [opened, setOpened] = useOpenedCommit(vaultPath, "github", addressed, nameCommit, () => {});
  const commitShown = opened?.hash ?? null;
  const isSideFolded = useIsSideFolded();
  const [columnRef, columnWidth] = useBoxWidth<HTMLDivElement>();
  const isSlim = columnWidth < SLIM_UNDER;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const keptScroll = useKeptScroll(`${vaultPath}:git-github-list`, scrollRef);
  const list = useFoldedList(commitShown !== null, "[data-row-index], [data-mark-index]");
  const listId = useId();

  /** What was pressed for the open commit: two branches can stand on one commit, and it can stand on the line and in the list too. */
  const [pressed, setPressed] = useState<{ on: "line" | "list" } | { on: "branch"; key: string } | null>(null);
  const rowOpen = useMemo(() => {
    const standing = answer?.branches.filter(({ hash }) => hash === commitShown) ?? [];
    if (pressed === null) return standing[0] ?? null;
    return standing.find((branch) => pressed.on === "branch" && rowKey(branch) === pressed.key) ?? null;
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
    setPressed({ on: "branch", key: rowKey(branch) });
    open(branch.hash);
    const run = asksOnOpen(branch.state) ? gravestRunOf(branch) : null;
    if (run !== null) github.openRun(run);
  };
  const openMark = (hash: string) => {
    setPressed({ on: "line" });
    open(hash);
  };
  const openListed = useCallback(
    (hash: string) => {
      setPressed({ on: "list" });
      open(hash);
    },
    [open],
  );

  const line = place?.line ?? null;
  const ink = (line === null ? undefined : inks.get(line.branch)) ?? "trunk";
  const reaches = useMemo(() => reachesOf(place?.deployments?.environments ?? []), [place?.deployments]);
  /** The environment whose missing commits a person asked for, by its name, or that they folded them; until then the first that lacks any. */
  const [chosen, setChosen] = useArrivalMemory<{ name: string | null } | null>(`${vaultPath}:git-github-lacks`, null);
  const [isPressed, setIsPressed] = useState(false);
  const lacksAny = reaches.flatMap((reach) => (reach.behind === null || reach.behind === 0 ? [] : [{ ...reach, behind: reach.behind }]));
  const named = chosen?.name ?? null;
  const shown = chosen !== null && named === null ? null : (lacksAny.find(({ names }) => named !== null && names.includes(named)) ?? lacksAny[0] ?? null);
  const showLacks = (key: string | null) => {
    setIsPressed(key !== null);
    setChosen({ name: reaches.find((reach) => reach.key === key)?.names[0] ?? null });
  };
  const notDeployedId = useId();
  const notDeployedRef = useRef<Pick<ListHandle, "focus"> | null>(null);
  const costOf = (branch: BranchChecks) => {
    const run = asksOnOpen(branch.state) && github.limitedUntil === null ? gravestRunOf(branch) : null;
    return run !== null && github.jobsOf(run) === null ? cost : undefined;
  };

  const intent = useFocusIntent();
  const close = () => {
    if (commitShown === null) return;
    const row = rowOpen === null ? null : rowKey(rowOpen);
    flushSync(() => setOpened(null));
    if (pressed?.on === "list" && notDeployedRef.current !== null) return notDeployedRef.current.focus(commitShown);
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

  const [isSwitchKept, setSwitchKept] = useState(true);
  const follow = (isOn: boolean) => void github.setFollowed(isOn).then(setSwitchKept);

  const failure = standingFailure(github);
  const words = failure === null || repository === null ? null : wordsOf(failure, repository, github.isFollowed);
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
      return <BranchCheckRows answer={answer} defaultBranch={line?.branch ?? null} opened={rowOpen === null ? null : rowKey(rowOpen)} hintOf={costOf} onOpen={openRow} />;
    }
    if (words !== null && failure !== null)
      return (
        <GithubLead {...words} isAlert>
          {failure.kind === "limited" && failure.resetsAt !== null ? null : press({ variant: "outline" }, t("askAgain"))}
          {failure.kind === "not-found" ? <OnGithub href={`https://github.com/${repository}`}>{t("openOnGitHub")}</OnGithub> : null}
        </GithubLead>
      );
    if (github.isFollowed)
      return (
        <GithubLead title={t("placeLead")} body={github.nextAskAt === null || isAsking ? t("asking") : t("follow.next", { time: momentOf(github.nextAskAt) })}>
          {github.nextAskAt === null || github.limitedUntil !== null ? null : press({ variant: "outline" }, t("askAgain"))}
        </GithubLead>
      );
    return (
      <GithubLead title={t("placeLead")} body={<>{t("leaves", { repository })}<span className="mt-2 block">{t("follow.when")}</span></>}>
        <Button size="sm" variant="primary" data-testid="git-github-follow-start" busy={github.isSwitching} busyLabel={t("follow.start")} onClick={() => follow(true)}>{t("follow.start")}</Button>
        {press({ variant: "outline" }, t("ask"))}
      </GithubLead>
    );
  };
  /** Without an answer and with a reason why, the line would only stand there unknown. */
  const isLineShown = repository !== null && line !== null && line.commits.length > 0 && (answer !== null || failure === null || failure.kind === "limited");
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
        <HeadLine kind="github" className={cn(LIST_END, away)} />
        <div
          ref={keptScroll}
          data-testid="git-column"
          onKeyDown={(event) => {
            if (event.key === "Escape") close();
          }}
          className={cn("relative -ml-(--git-row-out) min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain pl-(--git-row-out) pb-4 [scrollbar-width:none]", away)}
        >
          <GithubHead github={github} isSwitchKept={isSwitchKept} onFollow={follow} />
          {answer !== null && words !== null && github.limitedUntil === null ? <NoAnswerStrip {...words} /> : null}
          {isLineShown ? <MainLine line={line!} ink={ink} github={github} reaches={reaches} isSlim={isSlim} opened={commitShown} onOpen={openMark} shown={shown?.key ?? null} listId={notDeployedId} onShow={showLacks} /> : null}
          {body()}
          {isLineShown && shown !== null ? (
            <NotDeployed id={notDeployedId} ref={notDeployedRef} vaultPath={vaultPath} line={line!} ink={ink} reach={shown} ownName={ownName} opened={commitShown} isPressed={isPressed} scrollRef={scrollRef} onOpen={openListed} />
          ) : null}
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

/** An answer is told once, as it comes in. */
function Told({ github: { place, arrivedAt } }: { github: Github }) {
  const t = useTranslations("atlasGit.github");
  const momentOf = useMoment();
  const answer = place?.answer ?? null;
  const counts = answer === null ? [] : (["waiting", "failed", "running"] as const).filter((state) => answer.counts[state] > 0).map((state) => `${answer.counts[state]} ${t(`state.${state}`)}`);
  return <p role="status" data-testid="git-github-told" className="sr-only">{answer !== null && arrivedAt === answer.askedAt ? [t("asked", { when: momentOf(answer.askedAt) }), ...counts].join(", ") : null}</p>;
}
