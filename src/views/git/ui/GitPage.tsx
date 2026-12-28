import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "use-intl";

import { useTurnWait } from "@/shared/lib/git/repository/turn-wait";
import { cn } from "@/shared/lib/cn";
import { useFailureLookup } from "@/shared/lib/failures/use-failure-sentence";
import type { GitSearch } from "@/shared/lib/navigation/screen-searches";
import { useHydrated } from "@/shared/lib/render-timing/use-hydrated";
import { useGitLook } from "@/shared/lib/open-vault/git-look";
import { PageHeaderBar, TabBar, WaitStage } from "@/shared/ui";
import { PAGE_HEADER_FRAMES } from "@/shared/ui/layout/page-header-bar";
import { usePageFolds } from "@/shared/lib/navigation/use-page-folds";
import { PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from "@/shared/ui/tokens/page-frame";
import { describeRemoteState, useFollowVaultChanges, type RemoteAction } from "@/widgets/atlas-git-panel";
import { pushHeldBy, refreshChangedFileCount, RepositoryTab, useIsRemoteAhead, useKnownChangedFileCount, useNextCommit, type RepositoryTabHandle } from "@/widgets/git-repository";

import { readSyncBar, type WaitReason } from "../model/sync-bar";
import { useConnectRemote } from "../model/use-connect-remote";
import { useGitInit } from "../model/use-git-init";
import { useGitProbe } from "../model/use-git-probe";
import { useGitTab, type GitTab } from "../model/use-git-tab";
import { useOpenFolder } from "../model/use-open-folder";
import { usePushSkipsHook, useRepositoryState } from "../model/use-repository-state";
import { standingOf, useSyncActs } from "../model/use-sync-acts";
import { BranchLine } from "./bar/BranchLine";
import { ConnectRemote } from "./bar/ConnectRemote";
import { SyncAnswer } from "./bar/SyncAnswer";
import { SyncBar } from "./bar/SyncBar";
import { OntologyTab } from "./OntologyTab";
import { GitDataFolder, NotInitialized, NotInstalled, Unreadable } from "./setup/SetupStage";
import { NoVaultSetup } from "./setup/setup-panels";

type GitStage = "no-vault" | "loading" | "not-installed" | "error" | "git-data" | "not-initialized" | "ready";

/** The window's return raises the shared look a moment after its focus, which has read already. */
const SAME_RETURN_MS = 500;

/**
 * Git: one bar to sync from and two tabs under it, the whole repository first and the folder's
 * documents second. A folder that cannot be recorded yet shows what is missing instead. Every read on
 * arrival changes nothing; each write runs from its own press.
 */
export function GitPage({ search }: { search: GitSearch }) {
  const t = useTranslations("atlasGit");
  const failureLookup = useFailureLookup();
  // The exported HTML knows no folder yet; saying "no folder" there would flash before the app's own.
  const hydrated = useHydrated();
  const { vaultPath, reading, documentNames, pickAnother } = useOpenFolder();
  const { tab: addressed, selectTab, document: askedDocument, dropDocument, commit, nameCommit } = useGitTab(search, vaultPath);
  const { gitInstalled, probeGit } = useGitProbe(vaultPath);
  const { state, unreadable, readState, landed, isOnScreen } = useRepositoryState(vaultPath, failureLookup);
  const changedFiles = useKnownChangedFileCount(vaultPath);

  const status = state?.status ?? null;
  const remoteState = describeRemoteState(status);
  const repositoryTab = useRef<RepositoryTabHandle | null>(null);
  /**
   * Every read of this page: the bar and, where they are on the screen, the files, shown together. By
   * the end of an act another folder may be open, which it did not touch.
   */
  const readAll = useCallback(
    async (isAfterAct = false) => {
      if (!isOnScreen()) return null;
      if (repositoryTab.current) await repositoryTab.current.readAll(isAfterAct);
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
  const refreshAfterAct = useCallback(() => refreshAll(true), [refreshAll]);
  const readOnArrival = useEffectEvent(() => void readAll());
  // Before the tab's own effects, so the files are not read once for the tab and once for the page.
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
    firstSend: remoteState === "never-sent",
    refresh: refreshAfterAct,
    isOnScreen,
    failureLookup,
  });
  const onActedInTab = useCallback(() => {
    forget();
    return refreshAll();
  }, [forget, refreshAll]);
  const onActedInFiles = () => {
    forget();
    count();
  };
  /** A press was made since the person arrived, so its answer may take the focus the press leaves behind. */
  const [pressed, setPressed] = useState(false);
  const connectPress = useRef<HTMLButtonElement>(null);
  const remote = useConnectRemote({
    vaultPath,
    refresh: refreshAll,
    failureLookup,
    onConnected: (text, now) => tell({ tone: "said", place: "line", text }, now),
  });
  const init = useGitInit({ vaultPath, refresh: refreshAll, failureLookup });
  useFollowVaultChanges({ vaultPath, refresh: refreshAll, followBusy: running !== null || remote.running || init.initRunning });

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
  const remoteAhead = useIsRemoteAhead(vaultPath, status);
  const [nextCommit] = useNextCommit(vaultPath ?? "");
  const turnWait = useTurnWait(vaultPath);
  const bar =
    stage === "ready" && status ? readSyncBar({ status, remoteState, changedFiles, lastFetchMs: state?.lastFetchMs, running, remoteAhead, commit: pushHeldBy(nextCommit) }) : null;
  const skipsHook = usePushSkipsHook(vaultPath, bar?.presses != null && bar.presses.push.waits === null);

  const lastFetchMs = state?.lastFetchMs ?? null;
  const neverFetched = remoteState === "tracking" && state?.lastFetchMs === null;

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
    if (waits === null) void run(kind);
    else tell({ tone: "said", place: "bar", text: whyItWaits(waits) });
  };

  /** A narrow title bar has no room for an answer: it goes on the line under the tabs. */
  const answersOnLine = usePageFolds() || message?.place === "line" || stage === "error";
  /** Where the open tab puts the press that brings its list. */
  const [listSeat, setListSeat] = useState<HTMLElement | null>(null);
  const tab: GitTab = reading ? addressed : "repository";
  const unreadableStage = (reason: string | null, retry: () => void) => <Unreadable reason={reason} onRetry={retry} />;

  return (
    <main
      id="main"
      data-testid="git-page"
      data-stage={stage}
      // Takes the shell's height and scrolls inside, or short content collapses the canvas.
      className="@container/git flex h-full flex-col overflow-hidden bg-[color:var(--color-canvas)]"
    >
      <PageHeaderBar
        frame="panes"
        title={t("title")}
        titleAs={stage === "ready" ? "h1" : "p"}
        list={stage === "ready" ? <span ref={setListSeat} className="contents" /> : null}
        hasFoldedActions
        meta={stage === "ready" && status && vaultPath ? <BranchLine status={status} vaultPath={vaultPath} /> : null}
        actions={
          bar ? (
            <SyncBar
              reading={bar}
              lastFetchMs={lastFetchMs}
              neverFetched={neverFetched}
              skipsHook={skipsHook}
              message={answersOnLine ? null : message}
              whyItWaits={whyItWaits}
              wordsFor={wordsFor}
              onPress={press}
              connecting={remote.open}
              connectRef={connectPress}
              onConnect={() => {
                setPressed(true);
                remote.setOpen(!remote.open);
              }}
            />
          ) : null
        }
      />
      {bar && reading ? (
        <div
          data-page-toolbar=""
          className={cn(
            "flex h-[var(--page-toolbar-height)] shrink-0 items-stretch border-b",
            PAGE_HEADER_FRAMES.panes,
            // The repository's list and its page both begin under the title bar, so its tabs lie over the list's first row.
            tab === "repository" ? "z-1 -mb-(--page-toolbar-height) self-start border-transparent md:pr-0" : "border-[color:var(--color-divider)]",
          )}
        >
          <nav data-testid="git-tabs" className="flex min-w-0 items-center">
            <TabBar
              placement="toolbar"
              idPrefix="git"
              ariaLabel={t("title")}
              activeKey={tab}
              onSelect={(key) => selectTab(key === "ontology" ? "ontology" : "repository")}
              items={[
                { key: "repository", label: t("tabs.repository"), testId: "git-tab-repository" },
                { key: "ontology", label: t(`tabs.${reading}`), testId: "git-tab-ontology" },
              ]}
            />
          </nav>
        </div>
      ) : null}
      {turnWait ? <SyncAnswer message={{ tone: "said", place: "line", text: t("turnWait", { behind: turnWait.behind }) }} takesFocus={false} /> : null}
      {message && answersOnLine ? <SyncAnswer message={message} takesFocus={pressed} /> : null}
      {bar && !bar.presses && remote.open ? (
        <ConnectRemote
          url={remote.url}
          setUrl={remote.setUrl}
          running={remote.running}
          error={remote.error}
          onSubmit={() => void remote.submit()}
          onClose={() => {
            remote.setOpen(false);
            connectPress.current?.focus({ preventScroll: true });
          }}
        />
      ) : null}
      {stage === "ready" && vaultPath && status ? (
        <div
          {...(reading ? { id: `git-tabpanel-${tab}`, role: "tabpanel", "aria-labelledby": `git-tab-${tab}` } : {})}
          className="flex min-h-0 flex-1 flex-col"
        >
          {tab === "ontology" ? (
            <OntologyTab
              vaultPath={vaultPath}
              remoteBusy={running}
              lastFetchMs={lastFetchMs}
              standing={standingOf(state)}
              onWritten={() => void onActedInTab()}
              unreadable={unreadableStage}
              listSeat={listSeat}
            />
          ) : (
            <RepositoryTab key={vaultPath} vaultPath={vaultPath} documentNames={documentNames} status={status} ref={repositoryTab} listSeat={listSeat} hasTabs={reading !== null} document={askedDocument} onDocumentRead={dropDocument} commit={commit} nameCommit={nameCommit} readBar={readState} onActed={onActedInFiles} onPull={() => press("pull", bar?.presses?.pull.waits ?? null)} />
          )}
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
    </main>
  );
}
