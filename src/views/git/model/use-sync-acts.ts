import { useCallback, useState } from "react";
import { useTranslations } from "use-intl";

import { gitErrorMessage, gitFetch, gitPull } from "@/shared/lib/git/tauri-git";
import { parseNativeError } from "@/shared/lib/desktop-shell/native-error";
import type { FailureLookup } from "@/shared/lib/failures/failure-code";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { afterRest, holdFor } from "@/shared/lib/scheduling/delays";
import type { RemoteAction } from "@/widgets/atlas-git-panel";
import { asOwnAct, forgetRefusedPush, pushBranch } from "@/widgets/git-repository";

import type { RepositoryState } from "./use-repository-state";

/** A refused pull names this many files and counts the rest. */
const FILES_NAMED = 5;
/** An act that ends sooner shows no words of its own; words once shown stay long enough to read. */
const WORDS_AFTER_MS = 200;
const WORDS_STAY_MS = 400;

/** What the last press came to: short words stand in the bar, longer ones on a line under the tabs. */
export interface SyncMessage {
  tone: "said" | "failed";
  place: "bar" | "line";
  text: string;
  /** True as of the last fetch only, so its time stands beside it at every width. */
  asOfFetch?: boolean;
}

const said = (text: string): SyncMessage => ({ tone: "said", place: "bar", text });
const saidAtLength = (text: string): SyncMessage => ({ tone: "said", place: "line", text });
const failed = (text: string): SyncMessage => ({ tone: "failed", place: "line", text });

/** What makes an answer old: the branch, its commits, where it stands against the remote, an unfinished act. */
export function standingOf(state: RepositoryState | null): string {
  if (!state) return "";
  const { branch, headHash, upstream, ahead, behind, hasOrigin, operation } = state.status;
  return [branch, headHash, upstream, ahead, behind, hasOrigin, operation].join(" ");
}

/**
 * Fetch, Pull and Push, each only from its own press and one at a time. The answer is told after the
 * repository is read again, so it never stands beside old counts, and stays until the next press or
 * until the branch or its commits move.
 */
export function useSyncActs({
  vaultPath,
  state,
  firstSend,
  refresh,
  isOnScreen,
  failureLookup,
}: {
  vaultPath: string | null;
  state: RepositoryState | null;
  /** `origin` has never seen this branch: Push creates its remote branch and follows it. */
  firstSend: boolean;
  refresh: () => Promise<RepositoryState | null>;
  isOnScreen: () => boolean;
  failureLookup: FailureLookup;
}) {
  const t = useTranslations("atlasGit");
  const [running, setRunning] = useState<RemoteAction | null>(null);
  const [wordsFor, setWordsFor] = useState<RemoteAction | null>(null);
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
        return answer && said(t("remoteDoneFetch"));
      }
      if (kind === "pull") {
        const answer = await gitPull(vaultPath);
        if (!answer) return null;
        forgetRefusedPush(vaultPath);
        if (answer.ok) return said(answer.changedFiles === null ? t("remoteDonePullUncounted") : t("remoteDonePull", { count: answer.changedFiles }));
        const files = answer.changed ?? answer.inWay;
        const named = files.slice(0, FILES_NAMED);
        return failed(t(answer.changed ? "bar.pullChanged" : "bar.pullInWay", { count: files.length, name: named.join(", "), more: files.length - named.length }));
      }
      const { branch, headHash, upstream } = state.status;
      if (!branch || !headHash) throw "push-state-changed";
      // The commit the person saw is the one sent: a push after a later commit is refused.
      const answer = await pushBranch(vaultPath, { branch, head: headHash, upstream, isFirst: firstSend });
      if (!answer) return null;
      const refused = answer.message ? gitErrorMessage(answer.message, failureLookup) : answer.guidance;
      if (!answer.pushed) return refused ? failed(refused) : null;
      if (!answer.upstreamSet && answer.message) return failed(gitErrorMessage(answer.message, failureLookup));
      return firstSend ? saidAtLength(t("remoteDoneFirstSend", { branch })) : said(t("remoteDonePush"));
    },
    [vaultPath, state, firstSend, failureLookup, t],
  );

  const run = useCallback(
    async (kind: RemoteAction) => {
      setRunning(kind);
      setTold(null);
      let wordsSince: number | null = null;
      const cancelWords = afterRest(() => {
        wordsSince = Date.now();
        setWordsFor(kind);
      }, WORDS_AFTER_MS);
      const { answer, now } = await asOwnAct(vaultPath ?? "", async () => ({
        // The files in conflict stand under the bar, so what Git printed on the way to them stays out.
        answer: await act(kind).catch((error: unknown) => failed(gitErrorMessage(parseNativeError(error).code === "pull-conflict" ? "pull-conflict" : error, failureLookup))),
        now: await refresh(),
      }));
      cancelWords();
      if (wordsSince !== null) {
        const left = wordsSince + WORDS_STAY_MS - Date.now();
        if (left > 0) await new Promise<void>((resolve) => holdFor(resolve, left));
      }
      say(answer && { message: answer, standing: now ? standingOf(now) : standing });
      setWordsFor(null);
      setRunning(null);
    },
    [vaultPath, act, refresh, failureLookup, setTold, say, standing],
  );

  /** Another act of this screen was done, and the answer is about the one before it. */
  const forget = useCallback(() => setTold(null), [setTold]);

  return { running, wordsFor, message, run, tell, forget };
}
