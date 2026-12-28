import { useCallback } from "react";
import { useTranslations } from "use-intl";

import type { Stash } from "@/shared/contract/git-history";
import type { AgentHere } from "@/shared/lib/git/use-agents-here";
import { createBranch, dropStash, makeStash, restoreStash, returnStash, switchBranch, type BranchAnswer, type BranchRefusal, type BranchSwitched, type ChangesGo, type Here } from "@/shared/lib/git/repository/branch-acts";
import { gitRepositoryCommit } from "@/shared/lib/git/repository/history";
import { gitRepositoryChanges } from "@/shared/lib/git/repository/changes";
import { gitErrorMessage, type GitStatusResult } from "@/shared/lib/git/tauri-git";
import type { FailureLookup } from "@/shared/lib/failures/failure-code";
import { useLatestRef } from "@/shared/lib/use-latest-ref";

import type { GitPlace } from "../lib/git-place";
import { actWaitOf, branchActs, offerOver, offerWithoutStash, placeOfSaid, type ActWait, type BranchAct, type BranchSaid, type DroppedStash, type SwitchGoal, type SwitchOffer, type SwitchQuestion } from "./branch-acts";
import { asOwnAct } from "./own-acts";
import { useRefusalWords } from "./use-refusal-words";

export interface BranchActs {
  running: BranchAct | null;
  /** Why Switch, Stash and Pop would change nothing now. */
  waits: ActWait | null;
  asked: SwitchQuestion | null;
  said: BranchSaid | null;
  dropped: readonly DroppedStash[];
  /** Goes there, or asks first what becomes of the uncommitted files. */
  want: (goal: SwitchGoal) => Promise<void>;
  /** The answer to that question. */
  go: (way: ChangesGo) => Promise<void>;
  cancel: () => void;
  /** Where the last switch came from, with what it took along or put aside. */
  back: () => Promise<void>;
  /** Makes a branch from the checked-out commit and goes to it. Answers why its name cannot be taken. */
  create: (name: string, files: number) => Promise<string | null>;
  stash: (message?: string) => Promise<void>;
  /** `files` is `null` where they are not read yet. */
  pop: (stash: Stash, files: number | null) => Promise<void>;
  drop: (stash: Stash, files: number | null) => Promise<void>;
  putBack: (dropped: DroppedStash) => Promise<void>;
  /** The person went elsewhere: what the last act came to is read. */
  forget: () => void;
}

const FILES_KEPT = 5;
const BOTH: SwitchOffer = { kind: "both" };

interface SwitchTry {
  goal: SwitchGoal | null;
  from: Here;
  way: ChangesGo;
  files: Pick<SwitchQuestion, "files" | "total">;
  before: SwitchOffer | null;
}

/**
 * Branch, Switch, Stash, Pop and Delete, one at a time in a folder and each only from its own press. An act opens
 * what it made, whose head says what happened; a refusal goes to `onRefused` and leaves everything where it was.
 */
export function useBranchActs({ vaultPath, status, here, isBusy, refresh, isOnScreen, onOpen, onRefused, onBegin, failureLookup }: {
  vaultPath: string | null;
  status: GitStatusResult | null;
  /** The sessions in the open folder's own worktree, and no others. */
  here: readonly AgentHere[];
  /** Another act of this page runs. */
  isBusy: boolean;
  /** Reads the repository after an act, before its answer is shown. */
  refresh: () => Promise<unknown>;
  isOnScreen: () => boolean;
  onOpen: (place: GitPlace) => void;
  /** Says why, once the repository is read again. */
  onRefused: (words: string) => void;
  /** Takes away what an earlier act said. */
  onBegin: () => void;
  failureLookup: FailureLookup;
}): BranchActs {
  const t = useTranslations("atlasGit.act");
  const wordsOf = useRefusalWords();
  const folder = vaultPath ?? "";
  const [{ running, asked, said, dropped }, change] = branchActs.use(folder);
  const waits = actWaitOf(here, status, isBusy);
  /** An agent may begin while the question stands. */
  const waitsNow = useLatestRef(waits);
  const hasOpenAgent = here.some((session) => session.state === "open");
  const seen: Here = { branch: status?.detached ? null : (status?.branch ?? null), head: status?.headHash ?? null };

  const run = async (kind: BranchAct, work: () => Promise<void>, mustWait = true) => {
    if (!vaultPath || branchActs.of(folder).running) return;
    const wait = waitsNow.current;
    onBegin();
    if (wait !== null && (mustWait || wait === "busy")) return onRefused(t(`waits.${wait}`));
    change({ running: kind, asked: null, said: null });
    try {
      await asOwnAct(folder, work);
    } catch (error) {
      onRefused(gitErrorMessage(error, failureLookup));
    } finally {
      change({ running: null });
    }
  };
  /** Shown once the repository is read again, so no answer stands beside what it changed. */
  const open = async (next: BranchSaid) => {
    await refresh();
    change({ said: next });
    if (isOnScreen()) onOpen(placeOfSaid(next));
  };
  const refuse = async (answer: { kind: "refused"; why: BranchRefusal } | { kind: "failed"; code: string } | { kind: "unknown" }) => {
    await refresh();
    onRefused(answer.kind === "refused" ? wordsOf(answer.why) : answer.kind === "failed" ? gitErrorMessage(answer.code, failureLookup) : t("unknown"));
  };

  /** `before` is what the question offered as the person answered it; `null` where none can be asked. */
  const landSwitch = async (answer: BranchAnswer<BranchSwitched>, { goal, from, way, files, before }: SwitchTry): Promise<void> => {
    if (answer.kind === "switched") {
      await open({ kind: "switched", branch: answer.branch, from: from.branch, files: files.total, stash: answer.stash, isHookLeftOut: answer.isHookLeftOut, leftCommit: null });
      if (answer.notWritten.length > 0) onRefused(t("notWritten", { name: answer.notWritten.slice(0, FILES_KEPT).join(", "), more: Math.max(0, answer.notWritten.length - FILES_KEPT) }));
      return;
    }
    if (answer.kind === "only-stashed") return open({ kind: "stashed", stash: answer.stash, files: files.total, ended: { kind: "not-switched", changed: [] } });
    const ask = (offers: SwitchOffer) => goal !== null && change({ asked: { goal, seen: from, ...files, hasOpenAgent: false, offers } });
    if (answer.kind === "refused" && before !== null) {
      if (answer.why.kind === "in-way") return void ask(offerOver(answer.why, before));
      if (way === "stash" && answer.why.kind === "not-stashable") return void ask(offerWithoutStash(before, answer.why.files));
    }
    return refuse(answer);
  };
  const goTo = async (goal: SwitchGoal, from: Here, way: ChangesGo, files: SwitchTry["files"], before: SwitchOffer) => {
    const answer =
      goal.kind === "switch"
        ? await switchBranch(folder, { to: goal.to, changes: way, seen: from })
        : await createBranch(folder, { name: goal.name, start: { kind: "at", commit: goal.commit, changes: way }, seen: from });
    await landSwitch(answer, { goal, from, way, files, before });
  };

  /** Of one whose files the page has not read yet; 0 when they cannot be. */
  // eslint-disable-next-line no-restricted-syntax -- only a number in a sentence, which stands without it too
  const filesOf = async (stash: Stash, files: number | null) => files ?? (await gitRepositoryCommit(folder, stash.hash).catch(() => null))?.paths.length ?? 0;
  const countFiles = async () => (await gitRepositoryChanges(folder))?.total ?? 0;

  return {
    running,
    waits,
    asked,
    said,
    dropped,
    want: (goal) =>
      run("switch", async () => {
        const changes = await gitRepositoryChanges(folder);
        const files = { files: (changes?.rows ?? []).slice(0, FILES_KEPT).map(({ path, added, removed }) => ({ path, added, removed })), total: changes?.total ?? 0 };
        if (files.total > 0 || hasOpenAgent) change({ asked: { goal, seen, ...files, hasOpenAgent, offers: BOTH } });
        else await goTo(goal, seen, "bring", files, BOTH);
      }),
    go: async (way) => {
      if (asked === null) return;
      await run("switch", () => goTo(asked.goal, asked.seen, way, { files: asked.files, total: asked.total }, asked.offers));
    },
    cancel: useCallback(() => change({ asked: null }), [change]),
    back: async () => {
      if (said?.kind !== "switched" || said.from === null) return;
      const { from, stash, files } = said;
      await run("switch", async () => {
        const answer = await switchBranch(folder, { to: { kind: "local", branch: from }, changes: "bring", seen });
        if (answer.kind !== "switched") return landSwitch(answer, { goal: null, from: seen, way: "bring", files: { files: [], total: files }, before: null });
        if (stash === null) return open({ kind: "back", branch: from, files });
        const returned = await returnStash(folder, stash);
        if (returned.kind !== "returned") {
          await refuse(returned);
          return open({ kind: "stashed", stash, files, ended: { kind: "not-returned" } });
        }
        await open({ kind: "back", branch: from, files });
        return returned.kept ? onRefused(t(`kept.${returned.kept}`)) : undefined;
      });
    },
    create: async (name, files) => {
      let taken: string | null = null;
      await run("create", async () => {
        const answer = await createBranch(folder, { name, start: { kind: "here" }, seen });
        if (answer.kind === "refused" && (answer.why.kind === "name-taken" || answer.why.kind === "name-not-allowed")) taken = wordsOf(answer.why);
        else await landSwitch(answer, { goal: null, from: seen, way: "bring", files: { files: [], total: files }, before: null });
      });
      return taken;
    },
    stash: (message) =>
      run("stash", async () => {
        const files = await countFiles();
        const answer = await makeStash(folder, message ?? seen.branch);
        if (answer.kind === "made") await open({ kind: "stashed", stash: answer.stash, files, ended: { kind: "made" } });
        else await refuse(answer);
      }),
    pop: (stash, read) =>
      run("pop", async () => {
        const files = await filesOf(stash, read);
        const answer = await returnStash(folder, stash.hash);
        if (answer.kind === "returned") await open({ kind: "popped", files, message: stash.message, kept: answer.kept });
        else await refuse(answer);
      }),
    // It takes a name off a list and touches no file, so it waits for no agent.
    drop: (stash, read) =>
      run("drop", async () => {
        const files = await filesOf(stash, read);
        const answer = await dropStash(folder, stash.hash);
        if (answer.kind !== "dropped") return refuse(answer);
        change({ dropped: [{ stash, files }, ...branchActs.of(folder).dropped] });
        await refresh();
      }, false),
    putBack: ({ stash, files }) =>
      run("putBack", async () => {
        const answer = await restoreStash(folder, stash.hash);
        if (answer.kind !== "restored") return refuse(answer);
        await open({ kind: "stashed", stash: stash.hash, files, ended: { kind: "put-back" } });
        change({ dropped: branchActs.of(folder).dropped.filter((each) => each.stash.hash !== stash.hash) });
      }, false),
    forget: useCallback(() => change({ said: null }), [change]),
  };
}

