import { useCallback, useEffect, useRef } from "react";
import { useTranslations } from "use-intl";

import type { Stash } from "@/shared/contract/git-history";
import type { AgentHere } from "@/shared/lib/git/use-agents-here";
import { createBranch, deleteBranches, dropStash, makeStash, mergeBranch, prepareCreate, prepareSwitch, renameBranch, restoreBranches, restoreStash, returnStash, switchBranch, undoMerge, type AtConflict, type BranchAnswer, type BranchRefusal, type BranchSwitched, type BranchTip, type ChangesGo, type Here, type MergeLooked, type Prepared } from "@/shared/lib/git/repository/branch-acts";
import { gitRepositoryCommit } from "@/shared/lib/git/repository/history";
import { gitRepositoryChanges } from "@/shared/lib/git/repository/changes";
import { gitErrorMessage, type GitStatusResult } from "@/shared/lib/git/tauri-git";
import type { FailureLookup } from "@/shared/lib/failures/failure-code";
import { useLatestRef } from "@/shared/lib/use-latest-ref";

import { CHANGES, type GitPlace } from "../lib/git-place";
import { folderNameOf } from "../lib/looked-at";
import { isSameBranchName } from "../lib/named-branch";
import { actWaitOf, branchActs, branchOf, offerOver, offerWithoutStash, placeOfSaid, type ActWait, type BranchAct, type BranchesNotice, type BranchSaid, type DeleteAsked, type DroppedStash, type LeftCommit, type MergeNotice, type RenamedNotice, type SwitchGoal, type SwitchOffer, type SwitchQuestion } from "./branch-acts";
import { asOwnAct } from "./own-acts";
import { tellFilesMoved } from "./read-files";
import { useFoundNotice } from "./found-aside";
import { useKnownChangedFileCount } from "./use-changed-file-count";
import { useFailureWords, useRefusalWords, type SaidRefusal } from "./use-refusal-words";
import type { MergeSource } from "./use-merge";

/** As many branches as one press may bring back. */
const MOST_AT_ONCE = 1_000;

/** Why a merge did not begin, for the window that asked. */
export type MergeRefused = { kind: "refused"; why: SaidRefusal } | { kind: "waits"; wait: ActWait } | { kind: "found-aside" };

export interface BranchActs {
  running: BranchAct | null;
  /** Why Switch, Stash and Pop would change nothing now. */
  waits: ActWait | null;
  asked: SwitchQuestion | null;
  said: BranchSaid | null;
  dropped: readonly DroppedStash[];
  /** Commits a switch left behind on no branch. */
  left: readonly LeftCommit[];
  /** A changed file that Changes opens, once; `null` takes it back. */
  toSee: string | null;
  see: (path: string | null) => void;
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
  /** Merges what the person was shown. Answers why nothing was begun; anything else it came to is told in its place. */
  merge: (asked: { source: MergeSource; looked: MergeLooked; atConflict: AtConflict }) => Promise<MergeRefused | null>;
  /** Takes the merge that was said last back. */
  undoMerge: () => Promise<void>;
  landing: { before: string; commit: string; how: "forward" | "merge"; theirs: string } | null;
  mergeNotice: MergeNotice | null;
  closeMergeNotice: () => void;
  /** The question before merged branches are deleted; `null` takes it away. */
  askDelete: (asked: DeleteAsked | null) => void;
  toDelete: DeleteAsked | null;
  deleteBranches: (branches: readonly BranchTip[]) => Promise<void>;
  /** Makes those that the notice names again. */
  restoreBranches: () => Promise<void>;
  branchesNotice: BranchesNotice | null;
  deletedBranches: readonly BranchTip[];
  closeBranchesNotice: () => void;
  /** Gives a branch another name, also the checked-out one. Answers why that name cannot be taken. */
  rename: (branch: string, name: string) => Promise<string | null>;
  renamed: RenamedNotice | null;
  /** Gives the branch of the notice its earlier name. */
  renameBack: () => Promise<void>;
  closeRenamed: () => void;
  /** Closes what a press or the page found of a stash that was cut off. */
  closeFound: () => void;
  /** Git did something else, so what the last act came to no longer stands. */
  forget: () => void;
}

/** A question lists this many files at most and counts the rest. */
const FILES_LISTED = 200;
/** A sentence names this many. */
const FILES_NAMED = 5;
const BOTH: SwitchOffer = { kind: "both" };

interface SwitchTry {
  /** The press made the branch; else the goal says so. */
  isNew?: boolean;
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
export function useBranchActs({ vaultPath, status, here, isBusy, refresh, isOnScreen, onOpen, onRenamed, onRefused, onBegin, failureLookup }: {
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
  /** The open page may be that branch's. */
  onRenamed: (from: string, to: string) => void;
  /** Says why, once the repository is read again. */
  onRefused: (words: string) => void;
  /** Takes away what an earlier act said. */
  onBegin: () => void;
  failureLookup: FailureLookup;
}): BranchActs {
  const t = useTranslations("atlasGit.act");
  const wordsOf = useRefusalWords();
  const failureWords = useFailureWords(failureLookup);
  const { tellFound, wasPressed, closeFound } = useFoundNotice(status?.repoRoot ?? null);
  const folder = vaultPath ?? "";
  const knownFiles = useKnownChangedFileCount(vaultPath);
  const [{ running, asked, said, dropped, left, toSee, landing, mergeNotice, toDelete, branchesNotice, deletedBranches, renamed }, change] = branchActs.use(folder);
  const waits = actWaitOf(here, status, isBusy);
  /** Whether the page the act was pressed on still stands. One that has gone leads nobody anywhere: the person went to another screen, or to another project. */
  const isStanding = useRef(false);
  useEffect(() => {
    isStanding.current = true;
    return () => void (isStanding.current = false);
  }, []);
  const lead = (place: GitPlace) => {
    if (isStanding.current && isOnScreen()) onOpen(place);
  };
  /** An agent may begin while the question stands. */
  const waitsNow = useLatestRef(waits);
  const isBusyNow = useLatestRef(isBusy);
  const hasOpenAgent = here.some((session) => session.state === "open");
  const seen: Here = { branch: status?.detached ? null : (status?.branch ?? null), head: status?.headHash ?? null };

  /** After an act that wrote the files itself. */
  const readMoved = () => {
    tellFilesMoved(folder);
    return refresh();
  };
  /** What the last act said stands until this one is done: one that is refused or asks first changed nothing. */
  const run = async (kind: BranchAct, work: () => Promise<void>, { mustWait = true, keepsQuestion = false, closes = {} }: { mustWait?: boolean; keepsQuestion?: boolean; closes?: { toDelete?: null } } = {}) => {
    const under = branchActs.of(folder).running;
    if (!vaultPath || under === kind) return;
    const busy = under !== null || isBusyNow.current ? "busy" : null;
    const wait = (mustWait ? waitsNow.current : null) ?? busy;
    onBegin();
    if (wait !== null) return onRefused(t(`waits.${wait}`));
    wasPressed();
    change({ running: kind, landing: null, ...(kind === "rename" ? {} : { renamed: null }), ...(keepsQuestion ? {} : { asked: null }), ...closes });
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
    await readMoved();
    change({ said: next });
    lead(placeOfSaid(next));
  };
  const refuse = async (answer: { kind: "refused"; why: BranchRefusal } | { kind: "failed"; code: string } | { kind: "unknown" }) => {
    await refresh();
    if (answer.kind === "failed") return onRefused(failureWords(answer.code));
    if (answer.kind === "unknown") return onRefused(t("unknown"));
    return answer.why.kind === "found-aside" ? tellFound(answer.why.found) : onRefused(wordsOf(answer.why));
  };

  const notice = (part: Partial<MergeNotice> & Pick<MergeNotice, "ended">) =>
    change({ mergeNotice: { id: (branchActs.of(folder).mergeNotice?.id ?? 0) + 1, elsewhere: null, notWritten: [], left: [], changed: [], kept: [], said: [], ...part } });

  // eslint-disable-next-line no-restricted-syntax -- only a number or a title in a sentence, which stands without it too
  const commitOf = (hash: string) => gitRepositoryCommit(folder, hash).catch(() => null);
  const countFiles = async () => (await gitRepositoryChanges(folder))?.total ?? 0;
  /** Of `files` that came along, those uncommitted now: one the other branch has alike is no change there. */
  const cameAlong = async (files: number, notWritten: readonly string[] | null) => {
    if (files === 0) return 0;
    // eslint-disable-next-line no-restricted-syntax -- the branch is switched by now, and the earlier number stands in
    const now = await countFiles().catch(() => null);
    return now === null ? files : Math.min(files, Math.max(0, now - (notWritten?.length ?? 0)));
  };

  /** `before` is what the question offered as the person answered it; `null` where none can be asked. */
  const landSwitch = async (answer: BranchAnswer<BranchSwitched>, { goal, from, way, files, before, isNew = goal?.kind === "create" }: SwitchTry): Promise<void> => {
    if (answer.kind === "switched") {
      const leftCommit = answer.leftCommit === null ? null : { hash: answer.leftCommit, title: (await commitOf(answer.leftCommit))?.subject ?? "" };
      const madeAt = goal?.kind === "create" ? goal.commit : null;
      const others = branchActs.of(folder).left.filter(({ hash }) => hash !== leftCommit?.hash && hash !== madeAt);
      change({ left: leftCommit === null ? others : [leftCommit, ...others] });
      const { notWritten } = answer;
      const came = answer.stash === null ? await cameAlong(files.total, notWritten) : files.total;
      await open({ kind: "switched", branch: answer.branch, isNew, from: from.branch, files: came, stash: answer.stash, isHookLeftOut: answer.isHookLeftOut, isUnseen: notWritten === null, leftCommit });
      if (notWritten !== null && notWritten.length > 0) onRefused(t("notWritten", { name: notWritten.slice(0, FILES_NAMED).join(", "), more: Math.max(0, notWritten.length - FILES_NAMED) }));
      return;
    }
    if (answer.kind === "only-stashed") return open({ kind: "stashed", stash: answer.stash, files: files.total, ended: { kind: "not-switched", because: answer.because, left: answer.left } });
    if (answer.kind === "unclear") return open({ kind: "stashed", stash: answer.stash, files: files.total, ended: { kind: "unclear", asked: goal === null ? null : branchOf(goal), here: answer.here } });
    const ask = (offers: SwitchOffer, total = files.total) => goal !== null && change({ asked: { goal, seen: from, files: files.files, total, hasOpenAgent: false, offers } });
    if (answer.kind === "refused" && before !== null) {
      if (answer.why.kind === "in-way") return void ask(offerOver(answer.why, before));
      if (way === "stash" && (answer.why.kind === "not-stashable" || answer.why.kind === "converted" || answer.why.kind === "marked")) return void ask(offerWithoutStash(before, answer.why.files));
      if (answer.why.kind === "being-written") {
        await refresh();
        return void ask({ kind: "saved-meanwhile", files: answer.why.files }, await countFiles());
      }
    }
    return refuse(answer);
  };
  const prepare = (goal: SwitchGoal, from: Here, way: ChangesGo): Prepared<BranchAnswer<BranchSwitched>> =>
    goal.kind === "switch"
      ? prepareSwitch(folder, { to: goal.to, changes: way, seen: from })
      : prepareCreate(folder, { name: goal.name, start: { kind: "at", commit: goal.commit, changes: way }, seen: from });

  /** An agent on the checked-out branch goes on with a name that has gone, so that one alone waits for it. */
  const giveName = async (branch: string, name: string, follow: string | null, isBack: boolean) => {
    let taken: string | null = null;
    await run("rename", async () => {
      const answer = await renameBranch(folder, branch, name, follow);
      if (answer.kind === "refused" && !isBack && (answer.why.kind === "name-taken" || answer.why.kind === "name-not-allowed")) return void (taken = wordsOf(answer.why, name));
      const own = answer.kind !== "refused" ? null
        : answer.why.kind === "open-elsewhere" ? t("renameOpenElsewhere", { branch: answer.why.branch, folder: folderNameOf(answer.why.folder) })
        : answer.why.kind === "name-taken" ? t("renameNotUndone", { branch: answer.why.branch })
        : null;
      if (own !== null) {
        await refresh();
        return onRefused(own);
      }
      if (answer.kind !== "renamed") return refuse(answer);
      change({ said: null, renamed: { id: (renamed?.id ?? 0) + 1, from: answer.before, to: answer.branch, unfollowed: answer.unfollowed, isBack } });
      if (isStanding.current && isOnScreen()) onRenamed(answer.before, answer.branch);
      await refresh();
    }, { mustWait: seen.branch !== null && isSameBranchName(branch, seen.branch) });
    return taken;
  };

  /** Of one whose files the page has not read yet; 0 when they cannot be. */
  const filesOf = async (stash: Stash, files: number | null) => files ?? (await commitOf(stash.hash))?.paths.length ?? 0;

  return {
    running,
    waits,
    asked,
    said,
    dropped,
    left,
    toSee,
    see: useCallback(
      (path: string | null) => {
        change({ toSee: path, asked: null });
        if (path !== null) onOpen(CHANGES);
      },
      [change, onOpen],
    ),
    want: (goal) =>
      run("switch", async () => {
        // With no file to ask about, the way there is looked at beside them.
        const ahead = knownFiles === 0 && !hasOpenAgent ? prepare(goal, seen, "bring") : null;
        const changes = await gitRepositoryChanges(folder);
        const files = { files: (changes?.rows ?? []).slice(0, FILES_LISTED).map(({ path, added, removed }) => ({ path, added, removed })), total: changes?.total ?? 0 };
        if (files.total > 0 || hasOpenAgent) change({ asked: { goal, seen, ...files, hasOpenAgent, offers: BOTH } });
        else {
          change({ asked: null });
          await landSwitch(await (ahead ?? prepare(goal, seen, "bring"))(), { goal, from: seen, way: "bring", files, before: BOTH });
        }
      }, { keepsQuestion: true }),
    go: async (way) => {
      if (asked === null) return;
      const { goal, seen: from, files, total, offers } = asked;
      await run("switch", async () => landSwitch(await prepare(goal, from, way)(), { goal, from, way, files: { files, total }, before: offers }));
    },
    cancel: useCallback(() => change({ asked: null }), [change]),
    back: async () => {
      if (said?.kind !== "switched" || said.from === null) return;
      const { from, stash, files } = said;
      await run("switch", async () => {
        const answer = await switchBranch(folder, { to: { kind: "local", branch: from }, changes: "bring", seen });
        if (answer.kind !== "switched") return landSwitch(answer, { goal: null, from: seen, way: "bring", files: { files: [], total: files }, before: null });
        if (stash === null) return open({ kind: "back", branch: from, files: await cameAlong(files, answer.notWritten), returned: null });
        const returned = await returnStash(folder, stash);
        if (returned.kind !== "returned") {
          await refuse(returned);
          return open({ kind: "stashed", stash, files, ended: { kind: "not-returned" } });
        }
        const { kept, rewritten } = returned;
        await open({ kind: "back", branch: from, files, returned: { kept, rewritten } });
      });
    },
    create: async (name, files) => {
      let taken: string | null = null;
      await run("create", async () => {
        const answer = await createBranch(folder, { name, start: { kind: "here" }, seen });
        if (answer.kind === "refused" && (answer.why.kind === "name-taken" || answer.why.kind === "name-not-allowed")) taken = wordsOf(answer.why, name);
        else await landSwitch(answer, { goal: null, from: seen, way: "bring", files: { files: [], total: files }, before: null, isNew: true });
      });
      return taken;
    },
    stash: (message) =>
      run("stash", async () => {
        const files = await countFiles();
        const answer = await makeStash(folder, message ?? seen.branch);
        if (answer.kind === "made") await open({ kind: "stashed", stash: answer.stash, files, ended: { kind: "made", left: answer.left } });
        else if (answer.kind === "unclear") await open({ kind: "stashed", stash: answer.stash, files, ended: { kind: "unclear", asked: null, here: null } });
        else await refuse(answer);
      }),
    pop: (stash, read) =>
      run("pop", async () => {
        const files = await filesOf(stash, read);
        const answer = await returnStash(folder, stash.hash);
        if (answer.kind === "returned") await open({ kind: "popped", files, message: stash.message, returned: { kept: answer.kept, rewritten: answer.rewritten } });
        else await refuse(answer);
      }),
    // It takes a name off a list and touches no file, so it waits for no agent.
    drop: (stash, read) =>
      run("drop", async () => {
        const files = await filesOf(stash, read);
        const answer = await dropStash(folder, stash.hash);
        if (answer.kind !== "dropped") return refuse(answer);
        change({ dropped: [{ stash, files }, ...branchActs.of(folder).dropped], said: null });
        await refresh();
      }, { mustWait: false }),
    putBack: ({ stash, files }) =>
      run("putBack", async () => {
        const answer = await restoreStash(folder, stash.hash);
        if (answer.kind !== "restored") return refuse(answer);
        await open({ kind: "stashed", stash: stash.hash, files, ended: { kind: "put-back" } });
        change({ dropped: branchActs.of(folder).dropped.filter((each) => each.stash.hash !== stash.hash) });
      }, { mustWait: false }),
    landing,
    mergeNotice,
    closeMergeNotice: useCallback(() => change({ mergeNotice: null }), [change]),
    merge: async ({ source, looked, atConflict }) => {
      const wait = waitsNow.current;
      if (wait !== null) return { kind: "waits", wait };
      let refused: MergeRefused | null = null;
      await run("merge", async () => {
        const answer = await mergeBranch(folder, { from: source.from, commit: looked.commit, atConflict, seen: looked.here });
        switch (answer.kind) {
          case "merged": {
            const { how, before, commit, elsewhere, notWritten, kept } = answer;
            change({ landing: { before, commit, how, theirs: source.name }, mergeNotice: null });
            // What was counted before the press is of the branch the person saw.
            await open({ kind: "merged", branch: (elsewhere ?? looked.here).branch ?? "", theirs: source.name, commits: elsewhere === null ? looked.commits : null, before, commit });
            if (elsewhere !== null || notWritten === null || notWritten.length > 0 || kept.length > 0) notice({ ended: "merged", elsewhere, notWritten, kept });
            return;
          }
          case "stopped": {
            const { because, elsewhere } = answer;
            if (elsewhere !== null) notice({ ended: "stopped", elsewhere });
            if (because.kind !== "conflicts") return open({ kind: "merge-stopped", because: because.kind, said: because.kind === "no-commit" ? because.said : [] });
            change({ said: null });
            await readMoved();
            lead(CHANGES);
            return;
          }
          case "taken-back":
            await refresh();
            return onRefused(t("merged.takenBack"));
          case "only-stashed": {
            const { stash, left: still, kept, said: words } = answer;
            return open({ kind: "stashed", stash, files: 0, ended: { kind: "not-merged", left: still, kept, said: words } });
          }
          case "given-up": {
            const { left: still, changed, kept, said: words } = answer;
            await readMoved();
            return notice({ ended: "given-up", left: still, changed, kept, said: words });
          }
          case "refused":
            if (answer.why.kind === "found-aside") {
              refused = { kind: "found-aside" };
              if (looked.against?.kind !== "edits-aside") return refuse(answer);
              // This press was for them, and its window goes on by itself.
              await refresh();
              return tellFound(answer.why.found, false);
            }
            await refresh();
            refused = { kind: "refused", why: answer.why };
            return;
          default:
            return refuse(answer);
        }
      });
      return refused;
    },
    undoMerge: async () => {
      if (said?.kind !== "merged") return;
      const { branch, before, commit } = said;
      await run("undoMerge", async () => {
        const answer = await undoMerge(folder, { branch, before, commit });
        if (answer.kind !== "undone" && answer.kind !== "only-files") return refuse(answer);
        const { notWritten } = answer;
        const isWhole = notWritten?.length === 0;
        if (answer.kind === "undone" && isWhole) return open({ kind: "merge-undone", branch, commit: before });
        await refresh();
        change({ said: null });
        if (isWhole) return onRefused(t("merged.onlyFiles"));
        return notice({ ended: answer.kind, notWritten });
      });
    },
    toDelete,
    askDelete: useCallback((toDelete) => change({ toDelete }), [change]),
    // Like a stash's, these change a list of names and no file, so they wait for no agent.
    deleteBranches: async (branches) => {
      const against = toDelete?.against ?? "";
      await run("deleteBranches", async () => {
        const answer = await deleteBranches(folder, branches.map(({ name, hash }) => ({ name, hash })));
        if (answer.kind !== "deleted") return refuse(answer);
        const { deleted, left } = answer;
        const before = branchActs.of(folder).deletedBranches.filter(({ name }) => !deleted.some((tip) => tip.name === name));
        change({ deletedBranches: [...deleted, ...before] });
        await refresh();
        change({ branchesNotice: { kind: "deleted", left, against, id: (branchesNotice?.id ?? 0) + 1 } });
      }, { mustWait: false, closes: { toDelete: null } });
    },
    restoreBranches: async () => {
      await run("restoreBranches", async () => {
        const answer = await restoreBranches(folder, branchActs.of(folder).deletedBranches.slice(0, MOST_AT_ONCE));
        if (answer.kind !== "restored") return refuse(answer);
        const over = new Set([...answer.restored, ...answer.left.flatMap(({ name, because }) => (because === "commit-gone" ? [name] : []))]);
        change({ deletedBranches: branchActs.of(folder).deletedBranches.filter(({ name }) => !over.has(name)) });
        await refresh();
        change({ branchesNotice: { ...answer, id: (branchesNotice?.id ?? 0) + 1 } });
      }, { mustWait: false });
    },
    branchesNotice,
    deletedBranches,
    closeBranchesNotice: useCallback(() => change({ branchesNotice: null, deletedBranches: [] }), [change]),
    rename: (branch, name) => giveName(branch, name, null, false),
    renamed,
    renameBack: async () => {
      if (renamed !== null) await giveName(renamed.to, renamed.from, renamed.unfollowed, true);
    },
    closeRenamed: useCallback(() => change({ renamed: null }), [change]),
    closeFound,
    forget: useCallback(() => change({ said: null }), [change]),
  };
}

