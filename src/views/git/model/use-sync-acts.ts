import { useCallback, useEffect, useEffectEvent } from "react";
import { useTranslations } from "use-intl";

import type { ListedRefs } from "@/shared/contract/git-history";
import { gitErrorMessage, gitFetch, gitPull } from "@/shared/lib/git/tauri-git";
import { parseNativeError } from "@/shared/lib/desktop-shell/native-error";
import type { FailureLookup } from "@/shared/lib/failures/failure-code";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { afterRest, holdFor } from "@/shared/lib/scheduling/delays";
import type { RemoteAction } from "@/widgets/atlas-git-panel";
import { asOwnAct, folderMemory, forgetRefusedPush, pushBranch, tellFilesMoved } from "@/widgets/git-repository";

import { tellOfPull } from "./pull-notice";
import type { RepositoryState } from "./use-repository-state";

/** A refused pull names this many files and counts the rest. */
const FILES_NAMED = 5;
/** An act that ends sooner shows no words of its own; words once shown stay long enough to read. */
const WORDS_AFTER_MS = 200;
const WORDS_STAY_MS = 400;

/** What the last press came to: short words stand in the bar, longer ones on a line under it. */
export interface SyncMessage {
  tone: "said" | "failed";
  place: "bar" | "line";
  text: string;
  /** The remote was not reached, and its address may be why. */
  doubtsAddress?: boolean;
}

const said = (text: string): SyncMessage => ({ tone: "said", place: "bar", text });
const saidAtLength = (text: string): SyncMessage => ({ tone: "said", place: "line", text });
const failed = (text: string): SyncMessage => ({ tone: "failed", place: "line", text });
/** A service asks for a sign-in where nothing is at an address, as where the person may not see what is. */
const DOUBTS_ADDRESS: ReadonlySet<string> = new Set(["remote-unreachable", "remote-auth"]);
const failedWith = (error: unknown, failureLookup: FailureLookup): SyncMessage => ({ ...failed(gitErrorMessage(error, failureLookup)), doubtsAddress: DOUBTS_ADDRESS.has(parseNativeError(error).code ?? "") });

/** An act under way. It ends in Rust whatever screen the person is on by then. */
interface SyncRun {
  running: RemoteAction | null;
  /** Since when its words stand in the bar. */
  wordsSinceMs: number | null;
  /** What it came to, held until the repository is read again: the answer never stands beside old counts. */
  outcome: { message: SyncMessage | null } | null;
}

const NOTHING_RUNS: SyncRun = { running: null, wordsSinceMs: null, outcome: null };
const syncRuns = folderMemory<SyncRun>("git-sync-run", NOTHING_RUNS);

/** What makes an answer old: the branch, its commits, where it stands against the remote, an unfinished act. */
export function standingOf(state: RepositoryState | null): string {
  if (!state) return "";
  const { branch, headHash, upstream, ahead, behind, hasOrigin, operation } = state.status;
  return [branch, headHash, upstream, ahead, behind, hasOrigin, operation].join(" ");
}

/**
 * Fetch, Pull and Push, each only from its own press and one at a time in a folder. The answer is told
 * once this folder is on the screen and read again, and stays until the next press or until the branch
 * or its commits move.
 */
export function useSyncActs({
  vaultPath,
  state,
  refs,
  firstSend,
  refresh,
  isOnScreen,
  failureLookup,
}: {
  vaultPath: string | null;
  state: RepositoryState | null;
  /** The names on the screen: a stash that a Pull makes is not among them yet. */
  refs: ListedRefs | null;
  /** `origin` has never seen this branch: Push creates its remote branch and follows it. */
  firstSend: boolean;
  refresh: () => Promise<RepositoryState | null>;
  isOnScreen: () => boolean;
  failureLookup: FailureLookup;
}) {
  const t = useTranslations("atlasGit");
  const [{ running, wordsSinceMs, outcome }, changeRun] = syncRuns.use(vaultPath ?? "");
  const [told, setTold] = useArrivalMemory<{ message: SyncMessage; standing: string } | null>(vaultPath && `${vaultPath}:git-told`, null);
  const standing = standingOf(state);
  const message = told?.standing === standing ? told.message : null;
  /** What an act came to is no word about the folder that is open by then. */
  const say = useCallback(
    (next: { message: SyncMessage; standing: string } | null) => {
      if (isOnScreen()) setTold(next);
    },
    [isOnScreen, setTold],
  );
  /** `now` is the state read after the act this tells of; without it the words belong to what is on show. */
  const tell = useCallback(
    (next: SyncMessage, now: RepositoryState | null = null) => say({ message: next, standing: now ? standingOf(now) : standing }),
    [say, standing],
  );

  const act = useCallback(
    async (kind: RemoteAction): Promise<SyncMessage | null> => {
      if (!vaultPath || !state) return null;
      if (kind === "fetch") {
        const answer = await gitFetch(vaultPath);
        forgetRefusedPush(vaultPath);
        if (!answer) return null;
        if (answer.ok) return said(t("remoteDoneFetch"));
        return failed(t(answer.summary === "remote-writes-over-branches" ? "track.fetchWritesOver" : "autoPull.panel.noOrigin.title"));
      }
      if (kind === "pull") {
        const top = state.status.repoRoot ?? vaultPath;
        // One that failed without an answer, offline for example, says nothing of what an earlier one left.
        const answer = await gitPull(vaultPath);
        if (!answer) return null;
        tellOfPull(top, answer, refs);
        forgetRefusedPush(vaultPath);
        if (answer.ok) return said(answer.changedFiles === null ? t("remoteDonePullUncounted") : t("remoteDonePull", { count: answer.changedFiles }));
        // The notice says why, beside where the person's work is.
        if (answer.failed !== undefined) return null;
        const files = answer.changed ?? answer.inWay;
        const named = files.slice(0, FILES_NAMED);
        return failed(t(answer.changed ? "bar.pullChanged" : "bar.pullInWay", { count: files.length, name: named.join(", "), more: files.length - named.length }));
      }
      const { branch, headHash, upstream } = state.status;
      if (!branch || !headHash) throw "push-state-changed";
      // The commit the person saw is the one sent: a push after a later commit is refused.
      const answer = await pushBranch(vaultPath, { branch, head: headHash, upstream, isFirst: firstSend });
      if (!answer) return null;
      if (!answer.pushed) return answer.message ? failedWith(answer.message, failureLookup) : answer.guidance ? failed(answer.guidance) : null;
      if (!answer.upstreamSet && answer.message) return failed(gitErrorMessage(answer.message, failureLookup));
      return firstSend ? saidAtLength(t("remoteDoneFirstSend", { branch })) : said(t("remoteDonePush"));
    },
    [vaultPath, state, refs, firstSend, failureLookup, t],
  );

  const run = useCallback(
    async (kind: RemoteAction) => {
      changeRun({ ...NOTHING_RUNS, running: kind });
      setTold(null);
      const cancelWords = afterRest(() => changeRun({ wordsSinceMs: Date.now() }), WORDS_AFTER_MS);
      // The files in conflict stand under the bar, so what Git printed on the way to them stays out.
      const inWords = (error: unknown) => failedWith(parseNativeError(error).code === "pull-conflict" ? "pull-conflict" : error, failureLookup);
      const came = await asOwnAct(vaultPath ?? "", () => act(kind).catch(inWords));
      // One that stops in a conflict comes as an error, and has written files too.
      if (kind === "pull") tellFilesMoved(vaultPath ?? "");
      cancelWords();
      changeRun({ outcome: { message: came } });
    },
    [vaultPath, act, failureLookup, setTold, changeRun],
  );

  const land = useEffectEvent(async (came: NonNullable<SyncRun["outcome"]>, isLeft: () => boolean) => {
    const now = await asOwnAct(vaultPath ?? "", refresh);
    const left = wordsSinceMs === null ? 0 : wordsSinceMs + WORDS_STAY_MS - Date.now();
    if (left > 0) await new Promise<void>((resolve) => holdFor(resolve, left));
    // Whoever opens this folder next is told.
    if (isLeft()) return;
    say(came.message && { message: came.message, standing: now ? standingOf(now) : standing });
    changeRun(NOTHING_RUNS);
  });
  useEffect(() => {
    if (!outcome) return undefined;
    let isLeft = false;
    void land(outcome, () => isLeft);
    return () => {
      isLeft = true;
    };
  }, [vaultPath, outcome]);

  /** Another act of this screen was done, and the answer is about the one before it. */
  const forget = useCallback(() => setTold(null), [setTold]);

  return { running, wordsFor: wordsSinceMs === null ? null : running, message, run, tell, forget };
}
