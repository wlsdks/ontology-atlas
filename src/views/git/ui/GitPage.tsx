import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { useLocation } from "@tanstack/react-router";
import { useTranslations } from "use-intl";

import { useTurnWait } from "@/shared/lib/git/repository/turn-wait";
import { useAgentsHere } from "@/shared/lib/git/use-agents-here";
import { copyText } from "@/shared/lib/clipboard/copy-text";
import { cn } from "@/shared/lib/cn";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { useFailureLookup } from "@/shared/lib/failures/use-failure-sentence";
import type { GitSearch } from "@/shared/lib/navigation/screen-searches";
import { useHydrated } from "@/shared/lib/render-timing/use-hydrated";
import { useDismissibleMenu } from "@/shared/lib/overlays/use-dismissible-menu";
import { useTypingShortcuts } from "@/shared/lib/keyboard/use-typing-shortcut";
import { blockingSurfaceOpen } from "@/shared/lib/keyboard/use-destination-shortcuts";
import type { LocalBranch } from "@/shared/contract/git-history";
import { newWorktreeWindow } from "@/shared/lib/work-status/new-worktree-window";
import { isWorkStatusAvailable } from "@/shared/lib/work-status/tauri-work-status";
import { useGitLook } from "@/shared/lib/open-vault/git-look";
import { Button, LiveAnnouncer, PageHeaderBar, WaitStage } from "@/shared/ui";
import { PAGE_HEADER_FRAMES } from "@/shared/ui/layout/page-header-bar";
import { PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from "@/shared/ui/tokens/page-frame";
import { describeRemoteState, useFollowVaultChanges, type RemoteAction } from "@/widgets/atlas-git-panel";
import { openWorktreeInWork } from "@/shared/lib/navigation/session-arrival";
import { agentsOnBranches, CHANGES, GitSidebar, GithubProvider, HereBand, HeadLine, SideFoldedOver, pushHeldBy, refreshChangedFileCount, Repository, useChangingWorktrees, useIsRemoteAhead, useKnownChangedFileCount, useNextCommit, useBranchActs, useBranchInks, useSideFold, placeId, SwitchQuestion, BranchesNoticeCard, DeleteBranchesQuestion, RenameBranchQuestion, RenamedNoticeCard, type RenameAsked, MergeDrag, MergeQuestion, mergeSourceOf, isSameBranchName, type MergeSource, switchToOf, startOf, RowMenu, type MenuOf, MergeNoticeCard, placeOfId, useMerge, FoundAsideNotice, standingOfFound, useFoundAside, useGithub, branchActs as actsOf, placeOfSaid, type RepositoryHandle } from "@/widgets/git-repository";

import { closePullNotice, pullNotices, standingOfPull } from "../model/pull-notice";
import { readSyncBar, type WaitReason } from "../model/sync-bar";
import { typeableAddress, type OriginAddress } from "../model/origin-address";
import { useAutoPull } from "../model/use-auto-pull";
import { useConnectRemote } from "../model/use-connect-remote";
import { useGitInit } from "../model/use-git-init";
import { useGitProbe } from "../model/use-git-probe";
import { useGitPlace } from "../model/use-git-place";
import { useOpenFolder } from "../model/use-open-folder";
import { useLandedBranches } from "../model/use-landed-branches";
import { usePastDefault, usePushSkipsHook, useRepositoryState } from "../model/use-repository-state";
import { standingOf, useSyncActs } from "../model/use-sync-acts";
import { BranchFinder } from "./bar/BranchFinder";
import { AgentHere } from "./bar/AgentHere";
import { Account } from "./bar/Account";
import { AutoPull } from "./bar/AutoPull";
import { BandWords, hasBandWords } from "./bar/BandWords";
import { ConnectRemote } from "./bar/ConnectRemote";
import { PullNoticeCard } from "./bar/PullNoticeCard";
import { SyncAnswer } from "./bar/SyncAnswer";
import { NewBranchPanel, type NewBranch } from "./bar/NewBranchPanel";
import { SyncBar } from "./bar/SyncBar";
import { OntologyPlace } from "./OntologyPlace";
import { GitDataFolder, NotInitialized, NotInstalled, Unreadable } from "./setup/SetupStage";
import { NoVaultSetup } from "./setup/setup-panels";

type GitStage = "no-vault" | "loading" | "not-installed" | "error" | "git-data" | "not-initialized" | "ready";

/** ⇧⌘B, with Control where there is no Command. */
const NEW_BRANCH_KEY = { key: "b", meta: true, shift: true, alt: false };

/** The window's return raises the shared look a moment after its focus, which has read already. */
const SAME_RETURN_MS = 500;

/**
 * Git: one bar to sync from, and under it a sidebar of everything the repository names, the list of what
 * is open there and the page of what is open in that. A folder that cannot be recorded yet shows what is missing instead. Every read on
 * arrival changes nothing; each write runs from its own press.
 */
export function GitPage({ search }: { search: GitSearch }) {
  const t = useTranslations("atlasGit");
  const failureLookup = useFailureLookup();
  // The exported HTML knows no folder yet; saying "no folder" there would flash before the app's own.
  const hydrated = useHydrated();
  // Read as the page opens: it writes its place into the address right after, and that entry carries no state.
  const sentForName = useLocation({ select: ({ state }) => state.asksCommitName ?? false });
  const [asksName] = useState(sentForName);
  const { vaultPath, reading, documentNames, pickAnother } = useOpenFolder();
  const { gitInstalled, probeGit } = useGitProbe(vaultPath);
  const { state, refs, freshRefs, unreadable, readState, landed, isOnScreen } = useRepositoryState(vaultPath, failureLookup);
  const past = useLandedBranches(vaultPath, freshRefs, usePastDefault(vaultPath, freshRefs));
  const { here, everywhere } = useAgentsHere(vaultPath);
  const changing = useChangingWorktrees(vaultPath ?? "");
  const agents = useMemo(() => agentsOnBranches(refs, everywhere, changing), [refs, everywhere, changing]);
  const inks = useBranchInks(vaultPath ?? "", agents);
  const changedFiles = useKnownChangedFileCount(vaultPath);
  const [heldActs] = actsOf.use(vaultPath ?? "");
  const standsAnyway = (id: string) =>
    heldActs.dropped.some(({ stash }) => id === placeId({ kind: "stash", hash: stash.hash })) || (heldActs.said !== null && id === placeId(placeOfSaid(heldActs.said))) || heldActs.left.some(({ hash }) => id === placeId({ kind: "left", hash })) || (heldActs.renamed !== null && id === placeId({ kind: "branch", name: heldActs.renamed.to }));
  const { place, goTo, document: askedDocument, dropDocument, commit, nameCommit, openInHistory } = useGitPlace(search, vaultPath, { changedFiles, refs: freshRefs, hasOntology: reading !== null, standsAnyway });

  const github = useGithub(vaultPath, refs);

  const status = state?.status ?? null;
  const remoteState = describeRemoteState(status);
  const repository = useRef<RepositoryHandle | null>(null);
  /**
   * Every read of this page: the bar and, where they are on the screen, the files, shown together. By
   * the end of an act another folder may be open, which it did not touch.
   */
  const readAll = useCallback(
    async (isAfterAct = false) => {
      if (!isOnScreen()) return null;
      if (repository.current) await repository.current.readAll(isAfterAct);
      else (await readState()).land();
      return landed.current;
    },
    [isOnScreen, readState, landed],
  );
  /** The rail reads the count by itself on focus. */
  const count = useCallback(() => {
    if (vaultPath) void refreshChangedFileCount(vaultPath);
  }, [vaultPath]);
  const refreshAll = useCallback(
    (isAfterAct = false) => {
      count();
      return readAll(isAfterAct);
    },
    [count, readAll],
  );
  /** A Pull that stops halfway is settled among the changes, so it leads there. */
  const refreshAfterAct = useCallback(async () => {
    const wasStopped = Boolean(landed.current?.status.operation);
    const now = await refreshAll(true);
    if (now?.status.operation && !wasStopped) goTo(CHANGES);
    return now;
  }, [refreshAll, landed, goTo]);
  const readOnArrival = useEffectEvent(() => void readAll());
  // Before the effects of what stands under the bar, so the files are not read once for that and once for the page.
  const returnedAt = useRef(0);
  useLayoutEffect(() => {
    readOnArrival();
    // A commit in a terminal changes no file.
    const again = () => {
      returnedAt.current = Date.now();
      readOnArrival();
    };
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [vaultPath]);
  // Raised when history moves or a merge stops elsewhere, once a minute, and by the return just read above.
  const look = useGitLook();
  const seenLook = useRef(look);
  useEffect(() => {
    if (seenLook.current === look) return;
    seenLook.current = look;
    if (Date.now() - returnedAt.current > SAME_RETURN_MS) readOnArrival();
  }, [look]);
  const { running, wordsFor, message, run, tell, forget } = useSyncActs({
    vaultPath,
    state,
    refs,
    firstSend: remoteState === "never-sent",
    refresh: refreshAfterAct,
    isOnScreen,
    failureLookup,
  });
  const branchActs = useBranchActs({
    vaultPath,
    status,
    here,
    isBusy: running !== null,
    refresh: () => refreshAll(true),
    isOnScreen,
    onOpen: goTo,
    onRenamed: (from, to) => {
      if (place.kind === "branch" && place.name === from) goTo({ kind: "branch", name: to });
    },
    onRefused: (text) => tell({ tone: "failed", place: "line", text }, landed.current),
    onBegin: forget,
    failureLookup,
  });
  const found = useFoundAside({ vaultPath, top: status?.initialized ? status.repoRoot : null, readAgain: () => refreshAll(true) });
  const standingFound = found === null ? null : standingOfFound(found, refs);
  const top = (status?.initialized ? status.repoRoot : null) ?? vaultPath ?? "";
  const mine = { name: (status?.detached ? status.headShortHash : status?.branch) ?? "", isCommit: status?.detached === true };
  const merge = useMerge({ vaultPath, mine: mine.name, uncommitted: changedFiles ?? 0, acts: branchActs, failureLookup });
  const [toRename, setToRename] = useState<RenameAsked | null>(null);
  const branchNames = useMemo(() => new Set(refs?.branches.map(({ name }) => name)), [refs]);
  /** An agent works on under the name of the branch it is on. */
  const renameWaits = toRename === null || (branchActs.waits !== "busy" && !isSameBranchName(toRename.branch, mine.name)) ? null : branchActs.running === null ? branchActs.waits : null;
  const branchOfRow = (row: HTMLElement) => {
    const { side: id, branch } = row.dataset;
    const at = id === undefined ? null : placeOfId(id);
    const name = branch ?? (at?.kind === "branch" || at?.kind === "remote" ? at.name : undefined);
    return refs === null || name === undefined ? null : mergeSourceOf(refs, name);
  };
  const hasLanded = (source: MergeSource | null) => source?.from.kind === "local" && past?.landedAs?.[source.name] !== undefined;
  const mergeableOfRow = (row: HTMLElement) => {
    const source = branchOfRow(row);
    return hasLanded(source) ? null : source;
  };
  const menuOfRow = (row: HTMLElement): MenuOf | null => {
    const { side: id, commit, band } = row.dataset;
    if (band !== undefined) {
      const current = refs?.branches.find(({ isCurrent }) => isCurrent);
      return current === undefined ? null : { name: current.name, branch: null, hasLanded: false, start: { name: current.name, commit: current.hash }, hash: null, rename: { branch: current.name, isOpenElsewhere: false } };
    }
    const branch = branchOfRow(row);
    const at = id === undefined ? null : placeOfId(id);
    const start = refs === null ? null : at !== null ? startOf(refs, at) : commit === undefined ? null : { name: row.dataset.branch ?? commit.slice(0, 7), commit };
    const own = at?.kind === "branch" ? refs?.branches.find(({ name }) => name === at.name) : undefined;
    return start === null && branch === null ? null : { name: branch?.name ?? start?.name ?? "", branch, hasLanded: hasLanded(branch), start, hash: commit ?? null, rename: own === undefined ? null : { branch: own.name, isOpenElsewhere: own.openIn !== null } };
  };
  const [pullNotice] = pullNotices.use(top);
  const standingPull = standingOfPull(pullNotice, refs);
  /** The way back from an act ends with the next one that moves files or commits here. */
  const { forget: forgetBranchAct } = branchActs;
  const page = useRef<HTMLElement>(null);
  const intent = useFocusIntent();
  const onSeeChanges = () => {
    goTo(CHANGES);
    intent.focus(() => page.current?.querySelector<HTMLElement>('[data-side="changes"] [data-row-index]'));
  };
  /** What was pressed may have gone with its card, its window or its list; then the first of these that is there has the focus. */
  const focusIfLost = (...targets: string[]) => {
    const there = () => targets.map((target) => page.current?.querySelector<HTMLElement>(target)).find(Boolean);
    intent.focus(() => (document.activeElement === document.body ? there() : null), { preventScroll: true });
  };
  const rowOf = (branch: string) => `[data-side="${CSS.escape(`branch:${branch}`)}"] [data-row-index]`;
  const BRANCH_PRESS = '[data-testid="git-branch-press"]';
  const onRenameClosed = () => {
    setToRename(null);
    if (toRename !== null) focusIfLost('[data-testid="git-renamed-notice"] h2', rowOf(toRename.branch), BRANCH_PRESS);
  };
  const onActedInDocuments = useCallback(() => {
    forget();
    forgetBranchAct();
    return refreshAll();
  }, [forget, forgetBranchAct, refreshAll]);
  const onActedInFiles = () => {
    forget();
    forgetBranchAct();
    count();
  };
  const form = useDismissibleMenu({ closeOnBack: true });
  const [newBranch, setNewBranch] = useState<NewBranch>({ name: "", start: null });
  /** As the form was sent, should the question about the files be cancelled. */
  const toCreate = useRef<NewBranch>({ name: "", start: null });
  const openWork = (worktree: string) => {
    if (vaultPath) openWorktreeInWork({ worktree }, { repository: vaultPath, openFolder: vaultPath });
  };
  const { stash: makeStash } = branchActs;
  const stashWaits = branchActs.waits ? t(`act.waits.${branchActs.waits}`) : status?.headHash ? (changedFiles === 0 ? t("refused.nothingToStash") : null) : t("refused.noCommit");
  /** A press was made since the person arrived, so its answer may take the focus the press leaves behind. */
  const [pressed, setPressed] = useState(false);
  const connectPress = useRef<HTMLButtonElement>(null);
  const origin: OriginAddress | null = !status || (status.originAddress === undefined && !status.originHidesSignIn) ? null : { address: status.originAddress ?? null, hidesSignIn: status.originHidesSignIn === true, isOfBranch: !status.upstream || status.upstream.startsWith("origin/") };
  const remote = useConnectRemote({
    hasAddress: origin !== null,
    vaultPath,
    refresh: refreshAll,
    failureLookup,
    onConnected: (text, now) => tell({ tone: "said", place: "line", text }, now),
  });
  const changeRemote = () => {
    if (origin === null) return;
    setPressed(true);
    remote.change(typeableAddress(origin));
  };
  const init = useGitInit({ vaultPath, refresh: refreshAll, failureLookup });
  useFollowVaultChanges({ vaultPath, refresh: refreshAll, followBusy: running !== null || branchActs.running !== null || remote.running || init.initRunning });

  const stage: GitStage = !hydrated
    ? "loading"
    : !vaultPath
      ? "no-vault"
      : gitInstalled === false
        ? "not-installed"
        : unreadable !== null
          ? "error"
          : !status
            ? "loading"
            : status.initialized
              ? "ready"
              : status.holdsGitData
                ? "git-data"
                : "not-initialized";
  const autoPull = useAutoPull({
    vaultPath: stage === "ready" ? vaultPath : null,
    // Fetch, Pull and Push may end what it waits for, a refused sign-in among it.
    standing: `${standingOf(state)} ${running}`,
    // A stash changes only the files, and a merge or a switch may leave the branch where it was.
    touched: `${standingOf(state)} ${changedFiles} ${running} ${branchActs.running}`,
    isOnScreen,
    onMoved: () => void refreshAll(),
  });
  const { now: pulls } = autoPull;
  // Auto-pull asks origin too, for its own branch alone, and writes no FETCH_HEAD that would tell of it.
  const pullAskedMs = pulls?.isOn && pulls.askedAt !== null && status?.upstream === `origin/${pulls.branch}` ? Date.parse(pulls.askedAt) : null;
  const fetchedMs = state?.lastFetchMs ?? null;
  const lastFetchMs = pullAskedMs === null ? fetchedMs : Math.max(pullAskedMs, fetchedMs ?? 0);
  const remoteAhead = useIsRemoteAhead(vaultPath, status);
  const [nextCommit] = useNextCommit(vaultPath ?? "");
  const turnWait = useTurnWait(vaultPath);
  const bar =
    stage === "ready" && status ? readSyncBar({ status, remoteState, lastFetchMs: pullAskedMs === null ? state?.lastFetchMs : lastFetchMs, running, remoteAhead, commit: pushHeldBy(nextCommit) }) : null;
  const skipsHook = usePushSkipsHook(vaultPath, bar?.presses != null && bar.presses.push.waits === null);

  const neverFetched = remoteState === "tracking" && state !== null && lastFetchMs === null;

  const whyItWaits = (waits: WaitReason): string => {
    switch (waits) {
      case "running":
        return t("track.busyWait");
      case "merging":
        return t("bar.wait.merging");
      case "stopped":
        return t("stopped.body");
      case "detached":
        return t("bar.wait.detached");
      case "never-sent":
        return t("neverSent");
      case "no-upstream":
        return t("upstreamUnknown");
      case "nothing-to-push":
        return t("bar.wait.nothingToPush");
      case "pull-first":
        return t("bar.wait.pullFirst");
      case "unnamed":
        return t("bar.wait.unnamed");
    }
  };
  const press = (kind: RemoteAction, waits: WaitReason | null) => {
    setPressed(true);
    if (waits === null) {
      if (kind === "pull") forgetBranchAct();
      void run(kind);
    }
    else tell({ tone: "said", place: "bar", text: whyItWaits(waits) });
  };

  const { side, sideRef, openerRef } = useSideFold(page);
  // What an act came to stands beneath a sidebar that lies over the page.
  const isActing = branchActs.running !== null;
  const wasActing = useRef(isActing);
  const { close: closeSide } = side;
  useEffect(() => {
    if (wasActing.current && !isActing) closeSide();
    wasActing.current = isActing;
  }, [isActing, closeSide]);
  /** Under the press in the bar, wherever it is asked for. */
  const askNewBranch = (asked: NewBranch) => {
    // A branch is a name for a commit, and there is none.
    if (!status?.headHash) return tell({ tone: "said", place: "bar", text: t("refused.noCommit") });
    if (side.isOver) side.close();
    setNewBranch(asked);
    form.setOpen(true);
  };
  useTypingShortcuts([
    {
      combo: NEW_BRANCH_KEY,
      inFields: true,
      disabled: stage !== "ready",
      onFire: () => {
        if (!blockingSurfaceOpen()) askNewBranch({ name: "", start: null });
      },
    },
  ]);
  /** A narrow bar has no room for an answer: it goes on the line under it. */
  const answersOnLine = side.isNarrow || message?.place === "line" || stage === "error";
  /** Where the open place puts the press that brings its list. */
  const [listSeat, setListSeat] = useState<HTMLElement | null>(null);
  const closing = <Args extends unknown[]>(close: () => void, then: (...args: Args) => void) => (...args: Args) => {
    close();
    then(...args);
  };
  const branchPresses = {
    /** One that is checked out already, here or elsewhere, is opened to read. */
    onPick: ({ name, isCurrent, openIn }: LocalBranch) => (isCurrent || openIn !== null ? goTo({ kind: "branch", name }) : void branchActs.want({ kind: "switch", to: { kind: "local", branch: name } })),
    onNew: (name: string) => askNewBranch({ name, start: null }),
  };
  const askRename = (branch: string) => {
    const upstream = refs?.branches.find(({ name }) => name === branch)?.upstream;
    setToRename({ branch, isOnRemote: upstream?.kind === "held" && refs?.remotes.some((remote) => `${remote.name}/${branch}` === upstream.name) === true });
  };
  const unreadableStage = (reason: string | null, retry: () => void) => <Unreadable reason={reason} onRetry={retry} />;

  const picker: ComponentProps<typeof HereBand>["picker"] = ({ id, close }) =>
    refs === null ? null : <BranchFinder id={id} refs={refs} inks={inks} onPick={closing(close, branchPresses.onPick)} onNew={closing(close, branchPresses.onNew)} onRename={closing(close, askRename)} />;
  const band = status && { status, refs, past, agents, said: bar && hasBandWords(bar) ? <BandWords reading={bar} /> : null };
  /** What an act or Git has to say, right under the bar. */
  const askDelete = (merged: readonly LocalBranch[]) => {
    const remotes = (refs?.remotes ?? []).map(({ name }) => name);
    branchActs.askDelete({
      branches: merged.map(({ name, hash, committedAt }) => ({ name, hash, committedAt })),
      unticked: past?.likelyKept ?? [],
      against: past?.against ?? "",
      remote: github.repository !== null ? "GitHub" : (remotes.find((name) => name === "origin") ?? remotes[0] ?? null),
    });
  };
  const notes = (
    <>
      {turnWait ? <SyncAnswer message={{ tone: "said", place: "line", text: t("turnWait", { behind: turnWait.behind }) }} takesFocus={false} /> : null}
      {message && answersOnLine ? <SyncAnswer message={message} takesFocus={pressed} door={message.doubtsAddress && origin?.isOfBranch && !remote.open ? <Button size="sm" variant="outline" data-testid="git-answer-address" onClick={changeRemote}>{t("account.remoteChange")}</Button> : null} /> : null}
      {stage === "ready" && standingPull !== null ? <PullNoticeCard notice={standingPull} failureLookup={failureLookup} takesFocus={pressed} onOpenStash={(hash) => goTo({ kind: "stash", hash })} onClose={() => closePullNotice(top)} /> : null}
      {stage === "ready" && standingFound !== null ? <FoundAsideNotice notice={standingFound} onOpenStash={(hash) => goTo({ kind: "stash", hash })} onClose={branchActs.closeFound} /> : null}
      {stage === "ready" && branchActs.mergeNotice !== null ? <MergeNoticeCard notice={branchActs.mergeNotice} onClose={branchActs.closeMergeNotice} /> : null}
      {stage === "ready" && branchActs.branchesNotice !== null ? <BranchesNoticeCard notice={branchActs.branchesNotice} canComeBack={branchActs.deletedBranches.length} isBusy={branchActs.running === "restoreBranches"} onUndo={() => void branchActs.restoreBranches()} onClose={branchActs.closeBranchesNotice} /> : null}
      {stage === "ready" && branchActs.renamed?.isBack === false ? <RenamedNoticeCard notice={branchActs.renamed} isBusy={branchActs.running === "rename"} onUndo={() => void branchActs.renameBack().then(() => focusIfLost(rowOf(branchActs.renamed!.from), BRANCH_PRESS))} onClose={branchActs.closeRenamed} /> : null}
      <LiveAnnouncer message={branchActs.renamed?.isBack ? t("rename.undone", { to: branchActs.renamed.to }) : ""} />
      {bar && (!bar.presses || origin !== null) && remote.open ? (
        <ConnectRemote
          url={remote.url}
          setUrl={remote.setUrl}
          running={remote.running}
          error={remote.error}
          onSubmit={() => void remote.submit()}
          changes={bar.presses ? origin : null}
          onClose={() => {
            if (bar.presses) return remote.cancelChange();
            remote.setOpen(false);
            connectPress.current?.focus({ preventScroll: true });
          }}
        />
      ) : null}
    </>
  );
  const syncBar = bar && band ? (
    <SyncBar
      band={!side.isAway ? null : <HereBand {...band} said={bar && band.said ? <BandWords reading={bar} isBesideAgent={(agents.get(status?.branch ?? "") ?? "open") !== "open"} /> : null} picker={side.isOver ? null : picker} isOpen={place.kind === "history"} isInBar fold={side.isOver ? null : side} foldRef={openerRef} />}
        reading={bar}
      upstream={status?.upstream ?? null}
        lastFetchMs={lastFetchMs}
        neverFetched={neverFetched}
        skipsHook={skipsHook}
        message={answersOnLine ? null : message}
        whyItWaits={whyItWaits}
        running={running}
      wordsFor={wordsFor}
        onPress={press}
        connecting={remote.open}
        connectRef={connectPress}
        onConnect={() => {
          setPressed(true);
          remote.setOpen(!remote.open);
        }}
        newBranchRef={form.ref}
        newBranch={{
          isOpen: form.open,
          onPress: () => (form.open ? form.setOpen(false) : askNewBranch({ name: "", start: null })),
          form: form.open && status ? (
            <NewBranchPanel
              // Another start is asked for while it stands.
              key={newBranch.start?.commit ?? newBranch.name}
              vaultPath={vaultPath ?? ""}
              asked={newBranch}
              refs={refs}
              headCommit={status.headHash ?? null}
              headName={status.detached ? (status.headShortHash ?? "") : (status.branch ?? "")}
              files={changedFiles ?? 0}
              inks={inks}
              isBusy={branchActs.running !== null}
              wait={branchActs.waits && branchActs.running === null ? { words: t(`act.waits.${branchActs.waits}`), isAgent: branchActs.waits === "agentWorks" || branchActs.waits === "agentWaits" } : null}
              onCancel={() => form.setOpen(false)}
              onWorktree={
                isWorkStatusAvailable()
                  ? (branch, startsFrom) => {
                      form.setOpen(false);
                      newWorktreeWindow.openWith({ folder: vaultPath ?? top, top, branch, startsFrom });
                    }
                  : null
              }
              onCreate={async (name, start) => {
                toCreate.current = { name, start };
                const taken = start === null ? await branchActs.create(name, changedFiles ?? 0) : (await branchActs.want({ kind: "create", name, commit: start.commit }), null);
                if (taken === null) form.setOpen(false);
                return taken;
              }}
            />
          ) : null,
        }}
        stash={{ waits: stashWaits, onPress: () => (stashWaits === null ? void makeStash() : tell({ tone: "said", place: "bar", text: stashWaits })) }}
        agent={<AgentHere sessions={here} onOpenWork={openWork} />}
      end={
        <>
          {/* Without an origin the bar says so already. */}
          {pulls === null || (pulls.state.kind === "no-origin" && !pulls.isOn) ? null : (
            <AutoPull
              now={pulls}
              isUnread={autoPull.isUnread}
              isSetting={autoPull.isSetting}
              onSet={(isOn) => void autoPull.set(isOn).then((isDone) => isDone || tell({ tone: "failed", place: "line", text: t("autoPull.notSet") }, landed.current))}
              onSee={() => void autoPull.see()}
              onAsk={autoPull.ask}
              onOpenMove={(move) => openInHistory({ hash: move.before, changedMeanwhile: [] })}
            />
          )}
          <Account key={vaultPath} vaultPath={vaultPath ?? ""} head={status?.headHash} remote={origin} onChangeRemote={changeRemote} onSettingsWritten={() => void refreshAll()} asksName={asksName} />
        </>
      }
    />
  ) : null;

  return (
    <GithubProvider value={github}>
    <main
      ref={page}
      id="main"
      data-testid="git-page"
      data-stage={stage}
      // Takes the shell's height and scrolls inside, or short content collapses the canvas.
      className="@container/git flex h-full flex-col overflow-hidden subpixel-antialiased bg-[color:var(--color-canvas)]"
    >
      <PageHeaderBar
        title={t("title")}
        titleAs={stage === "ready" ? "h1" : "p"}
        list={
          stage === "ready" ? (
            <span ref={setListSeat} className="contents" />
          ) : null
        }
      />
      {stage === "ready" ? null : notes}
      {stage === "ready" && vaultPath && status ? (
        <div className="relative flex min-h-0 flex-1">
          {side.isShown || side.isLeaving ? <GitSidebar ref={sideRef} key={vaultPath} vaultPath={vaultPath} {...band!} dropped={branchActs.dropped} left={branchActs.left} changes={changedFiles} reading={reading} place={place} fold={side} picker={picker} onOpen={goTo} onNewBranch={() => askNewBranch({ name: "", start: null })} onDeleteMerged={askDelete} /> : null}
          {side.isOver ? <div aria-hidden data-testid="git-side-outside" onPointerDown={side.close} className="absolute inset-0 z-9" /> : null}
          {/* The second press of a double one would else reach the list under it. */}
          {side.isLeaving && side.isNarrow ? <div aria-hidden data-testid="git-side-leaving" className="absolute inset-y-0 left-0 z-9 w-(--git-side-w)" /> : null}
          <div inert={side.isOver} className={cn("flex min-h-0 min-w-0 flex-1 flex-col transition-opacity duration-(--motion-settle)", side.isLeaving && !side.isNarrow && "relative", side.isOver && "opacity-(--opacity-stepped-back)")}>
            {syncBar}
            <div data-side-glides="" className="flex min-h-0 min-w-0 flex-1 flex-col">
              {notes}
              <SideFoldedOver isAway={side.isAway} isCovered={side.isOver} vaultPath={vaultPath} changes={changedFiles} open={place} reading={reading} onOpen={goTo}>
                {place.kind === "ontology" ? (
                  <OntologyPlace
                    head={side.isAway ? <HeadLine kind="ontology" className="pr-5" /> : null}
                    vaultPath={vaultPath}
                    remoteBusy={running}
                    lastFetchMs={lastFetchMs}
                    standing={standingOf(state)}
                    onWritten={() => void onActedInDocuments()}
                    unreadable={unreadableStage}
                    listSeat={listSeat}
                  />
                ) : (
                  <Repository
                    key={vaultPath}
                    ref={repository}
                    vaultPath={vaultPath}
                    place={place}
                    refs={refs}
                    past={past}
                    agents={agents}
                    documentNames={documentNames}
                    status={status}
                    document={askedDocument}
                    onDocumentRead={dropDocument}
                    commit={commit}
                    nameCommit={nameCommit}
                    onCommitGone={(hash) => tell({ tone: "said", place: "line", text: t("commitNotHere", { hash: hash.slice(0, 8) }) })}
                    onOpenInHistory={openInHistory}
                    readBar={readState}
                    onActed={onActedInFiles}
                    onPull={() => press("pull", bar?.presses?.pull.waits ?? null)}
                    branchActs={branchActs}
                    onMerge={merge.ask}
                    onNewBranch={(start) => askNewBranch({ name: "", start })}
                    onOpenWork={openWork}
                    onSeeChanges={onSeeChanges}
                    listSeat={listSeat}
                  />
                )}
              </SideFoldedOver>
            </div>
          </div>
        </div>
      ) : (
        <div className={cn("relative flex min-h-0 flex-1 flex-col overflow-y-auto", PAGE_HEADER_FRAMES.page, PAGE_STAGE_FILL)}>
          {stage === "no-vault" ? (
            <NoVaultSetup />
          ) : stage === "not-installed" ? (
            <NotInstalled
              onRecheck={() => {
                void probeGit();
                void refreshAll();
              }}
            />
          ) : stage === "error" ? (
            <Unreadable reason={unreadable} onRetry={() => void refreshAll()} />
          ) : stage === "git-data" ? (
            <GitDataFolder onPick={pickAnother} />
          ) : stage === "not-initialized" ? (
            <NotInitialized
              running={init.initRunning}
              error={init.initError}
              copyState={init.initCopyState}
              onInit={() => void init.startTracking()}
              onCopyCommand={init.copyInitCommand}
            />
          ) : (
            <WaitStage
              mark="reading"
              title={t("loading")}
              delayed
              data-testid="git-loading"
              className={PAGE_WAIT_LIFT}
            />
          )}
        </div>
      )}
      {stage === "ready" && vaultPath ? <MergeDrag page={page} vaultPath={vaultPath} mine={mine} sourceOf={mergeableOfRow} waits={branchActs.waits} onDrop={merge.ask} /> : null}
      {stage === "ready" ? (
        <RowMenu
          page={page}
          menuOf={menuOfRow}
          canSwitch={(source) => refs !== null && switchToOf(refs, source) !== null}
          onMerge={merge.ask}
          onSwitch={(source) => {
            const to = refs && switchToOf(refs, source);
            if (to) void branchActs.want({ kind: "switch", to });
          }}
          onNewBranch={(start) => askNewBranch({ name: "", start })}
          onRename={askRename}
          onCopyHash={(hash) => void copyText(hash).then((isCopied) => tell({ tone: "said", place: "bar", text: t(isCopied ? "copied" : "copyFailed") }))}
        />
      ) : null}
      <MergeQuestion vaultPath={vaultPath ?? ""} asked={merge.asked} onMerge={() => void merge.go()} onStop={merge.stop} onCancel={merge.cancel} onAgain={merge.again} onSee={branchActs.see} />
      <DeleteBranchesQuestion asked={branchActs.toDelete} isBusy={running !== null || branchActs.running !== null} onDelete={(branches) => void branchActs.deleteBranches(branches)} onCancel={() => branchActs.askDelete(null)} />
      <RenameBranchQuestion asked={toRename} names={branchNames} wait={renameWaits === null ? null : t(`act.waits.${renameWaits}`)} isBusy={branchActs.running === "rename"} onRename={branchActs.rename} onClose={onRenameClosed} />
      <SwitchQuestion asked={branchActs.asked} onGo={(way) => void branchActs.go(way)} onCancel={() => {
        const isForNew = branchActs.asked?.goal.kind === "create";
        branchActs.cancel();
        // The name that was typed is still to be used.
        if (isForNew) askNewBranch(toCreate.current);
      }} onAgain={(goal) => void branchActs.want(goal)} onSee={branchActs.see} />
    </main>
    </GithubProvider>
  );
}
