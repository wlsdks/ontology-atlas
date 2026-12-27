import { useCallback, useState } from "react";
import { useVaultSessionIdentityScope } from "@/entities/vault-session";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import {
  type LibraryWorkActivity,
  type LibraryWorkEvent,
  EMPTY_LIBRARY_WORK_ACTIVITY,
  beginLibraryWork,
  appendLibraryWorkReceipt,
  clearLibraryWork,
  completeLibraryWork,
  completedAgentReadEvent,
  agentStepResult,
  libraryWorkErrorEvent,
  libraryWorkEventFromAgentSnapshot,
  libraryWorkEventFromLocalSnapshot,
  localCompileWaitingEvent,
  successfulLocalWriteEvents,
} from "@/features/library";
import type { TalkEvent, TalkTurnActivity, TalkTurnToolActivity } from "@/features/agent-talk";
import { observeWritingResult, observeWritingWork } from "../../lib/compile/writing-run";
import { useObservedWikiWork } from "../../lib/wiki/use-observed-wiki-work";
import { useLibraryAgent } from "../../lib/agent/use-library-agent";

export function useLibraryWorkActivity({
  workVaultScope, nativeVaultRootPath, wikiRevisionStamp, ownSaves, agent,
}: {
  workVaultScope: ReturnType<typeof useVaultSessionIdentityScope>;
  nativeVaultRootPath: string | null;
  wikiRevisionStamp: Map<string, number>;
  /** `selfEditTimestamps` of the open folder. */
  ownSaves: ReadonlyMap<string, number>;
  agent: ReturnType<typeof useLibraryAgent>;
}) {
  const [agentActivity, setAgentActivity] = useState<TalkTurnActivity | null>(null);
  const [libraryWorkActivity, setLibraryWorkActivity] = useState<LibraryWorkActivity>(
    EMPTY_LIBRARY_WORK_ACTIVITY,
  );
  /* Work the agent and the folder report arrives through effects that follow their state; each update
     folds into the activity in the order it was reported. */
  const scheduleLibraryWork = setLibraryWorkActivity;
  const handleTalkToolActivityChange = useCallback(
    (snapshot: TalkTurnToolActivity | null) => {
      const event = snapshot
        ? libraryWorkEventFromAgentSnapshot(snapshot, nativeVaultRootPath, Date.now())
        : null;
      observeWritingWork(workVaultScope, event);
      setLibraryWorkActivity((current) =>
        event ? beginLibraryWork(current, event) : clearLibraryWork(current),
      );
    },
    [nativeVaultRootPath, workVaultScope],
  );
  const localToolActivity = agent.localCompile.toolActivity;
  const localWorkInScope = agent.localCompile.originVaultScope === workVaultScope;
  const localReviewVisible = agent.route === "local" && localWorkInScope && agent.localCompile.status !== "idle";
  const localReviewBusy = agent.localCompile.status === "running" || agent.localCompile.status === "applying";
  const handleTerminalToolObservation = useCallback((event: Extract<TalkEvent, { kind: "tool" }>) => {
    const receipt = completedAgentReadEvent(event, nativeVaultRootPath, Date.now());
    if (receipt) setLibraryWorkActivity((current) => completeLibraryWork(current, receipt));
    const step = agentStepResult(event, nativeVaultRootPath);
    if (step) observeWritingResult(workVaultScope, step);
  }, [nativeVaultRootPath, workVaultScope]);
  /*
   * The local agent reports its work only as state (`agent.localCompile`). Each report is folded into
   * the activity in the render that first reads it, React's "adjusting state when a prop changes", so
   * the activity never lags its report by a commit.
   */
  const localReport = {
    reading: agent.route === "local" && localWorkInScope,
    toolActivity: localToolActivity,
    status: agent.localCompile.status,
    turnId: agent.localCompile.turn?.id ?? null,
    proposal: agent.localCompile.card?.proposal ?? null,
    writtenPaths: agent.localCompile.writtenPaths,
    root: nativeVaultRootPath,
  };
  const [foldedReport, setFoldedReport] = useState<typeof localReport | null>(null);
  if (!sameLocalReport(foldedReport, localReport)) {
    setFoldedReport(localReport);
    const update = localReportUpdate(foldedReport, localReport);
    if (update) setLibraryWorkActivity(update);
  }
  const latestReport = useLatestRef(localReport);
  // A new folder starts the activity over; the local agent's report in hand is folded in again.
  const resetObservedWork = useCallback(() => {
    setLibraryWorkActivity(() => localReportUpdate(null, latestReport.current)?.(EMPTY_LIBRARY_WORK_ACTIVITY) ?? EMPTY_LIBRARY_WORK_ACTIVITY);
  }, [latestReport]);
  const receiveObservedWork = useCallback((receipts: readonly LibraryWorkEvent[]) => {
    scheduleLibraryWork((current) => receipts.reduce(appendLibraryWorkReceipt, current));
  }, [scheduleLibraryWork]);
  const changedWikiPages = useObservedWikiWork(workVaultScope, wikiRevisionStamp, ownSaves, resetObservedWork, receiveObservedWork);

  return {
    agentActivity, setAgentActivity, libraryWorkActivity, setLibraryWorkActivity,
    scheduleLibraryWork, handleTalkToolActivityChange, localToolActivity, localWorkInScope,
    localReviewVisible, localReviewBusy, handleTerminalToolObservation, resetObservedWork,
    receiveObservedWork, changedWikiPages,
  };
}

type LocalReport = {
  reading: boolean;
  toolActivity: ReturnType<typeof useLibraryAgent>["localCompile"]["toolActivity"];
  status: ReturnType<typeof useLibraryAgent>["localCompile"]["status"];
  turnId: string | null;
  proposal: NonNullable<ReturnType<typeof useLibraryAgent>["localCompile"]["card"]>["proposal"] | null;
  writtenPaths: ReturnType<typeof useLibraryAgent>["localCompile"]["writtenPaths"];
  root: string | null;
};

function sameLocalReport(a: LocalReport | null, b: LocalReport): boolean {
  return a !== null && a.reading === b.reading && a.toolActivity === b.toolActivity && a.status === b.status
    && a.turnId === b.turnId && a.proposal === b.proposal && a.writtenPaths === b.writtenPaths && a.root === b.root;
}

type ActivityUpdate = (current: LibraryWorkActivity) => LibraryWorkActivity;

/** What a new local report adds to the activity: the steps the report changed, in the order they were read. */
function localReportUpdate(before: LocalReport | null, now: LocalReport): ActivityUpdate | null {
  if (!now.reading) return null;
  const steps: ((current: LibraryWorkActivity, at: number) => LibraryWorkActivity)[] = [];
  const changed = <K extends keyof LocalReport>(...keys: K[]) => before === null || !before.reading || keys.some((key) => before[key] !== now[key]);
  if (now.toolActivity && changed("toolActivity", "root")) {
    const snapshot = now.toolActivity;
    steps.push((current, at) => {
      const event = libraryWorkEventFromLocalSnapshot(snapshot, now.root, at);
      if (!event) return current;
      return event.phase === "active" ? beginLibraryWork(current, event) : completeLibraryWork(current, event);
    });
  }
  if (now.status === "waiting" && now.turnId && changed("status", "turnId", "proposal")) {
    const { proposal, turnId } = now;
    steps.push((current, at) => {
      const event = localCompileWaitingEvent(turnId, at, Boolean(proposal),
        proposal?.changes.flatMap((change) => change.files.map((file) => file.path)));
      return event ? beginLibraryWork(current, event) : clearLibraryWork(current);
    });
  }
  if (changed("status", "turnId", "writtenPaths")) {
    const turnId = now.turnId;
    if (now.status === "written" && turnId) {
      steps.push((current, at) => successfulLocalWriteEvents(now.writtenPaths, turnId, at).reduce(completeLibraryWork, clearLibraryWork(current)));
    } else if (now.status === "failed" && turnId) {
      steps.push((current, at) => completeLibraryWork(clearLibraryWork(current), libraryWorkErrorEvent(`local:${turnId}:failure`, at)));
    } else if (now.status === "idle" || now.status === "running" || now.status === "applying") {
      steps.push((current) => clearLibraryWork(current));
    }
  }
  // Stamped as the activity takes the report in.
  return steps.length ? (current) => {
    const at = Date.now();
    return steps.reduce((activity, step) => step(activity, at), current);
  } : null;
}
