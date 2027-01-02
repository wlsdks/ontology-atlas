import type { Page } from "@playwright/test";

import type { Acts } from "../../../src/shared/lib/atlas-client/call";
import type { BranchesDeleted, BranchesRestored, BranchMerged, BranchRefusal, BranchRenamed, BranchSwitched, FoundAside, Here, MergeFrom, MergeLooked, MergeToUndo, MergeUndone, StashReturned } from "../../../src/shared/contract/branch-acts";
import type { ListedRefs, LocalBranch, Stash } from "../../../src/shared/contract/git-history";
import { fakeOperations } from "../fake-operations";
import { installGitBridge, type GitAnswers } from "./git-bridge";
import { answerRepository, changesWith, commitLike, nowAnswers, recordedChanges, type RepositoryAnswers } from "./repository-answers";

type BranchAct = "branch_switch" | "branch_create" | "stash_make" | "stash_return" | "stash_drop" | "stash_restore" | "branch_merge" | "merge_undo" | "branches_delete" | "branches_restore" | "branch_rename";
type Rows = Parameters<typeof changesWith>[0];

/** The act a person pressed, with what the page asked Rust for. */
export type Pressed = { [Name in BranchAct]: { act: Name; input: Acts[Name]["input"] } }[BranchAct];

export interface ActingRepository {
  /** Only what was pressed: a look that was refused is no press. */
  pressed: Pressed[];
  /** Refuses the next look at an act. */
  refuse: (act: BranchAct, why: BranchRefusal) => void;
  /** Fails the next look at an act, about no file or branch. */
  fail: (act: BranchAct, code: Acts[BranchAct]["code"]) => void;
  /** What the next Pop says beside the files being back. */
  endPop: (as: Partial<Extract<StashReturned, { kind: "returned" }>>) => void;
  /** Ends the next switch in another way than *switched*. */
  endSwitch: (as: (stash: string | null) => BranchSwitched) => void;
  /** The next switch is done by Git, and answered once this is over. */
  holdSwitch: (until: Promise<void>) => void;
  /** What a look at a merge says beside 7 commits and 25 files without a conflict. */
  mergeLooks: (as: Partial<MergeLooked>) => void;
  /** Ends the next merge in another way than *merged*; while it is awaited, Git is at work. */
  endMerge: (as: () => BranchMerged | Promise<BranchMerged>) => void;
  /** Ends the next undoing of a merge in another way than whole. */
  endUndoMerge: (as: MergeUndone) => void;
  /** The next press of Delete leaves these where they stand. */
  leaveBranches: (left: Extract<BranchesDeleted, { kind: "deleted" }>["left"]) => void;
  /** The next Undo of it does not bring these back, and is answered once `until` is over. */
  leaveDeleted: (left: Extract<BranchesRestored, { kind: "restored" }>["left"], until?: Promise<void>) => void;
  /** The merge stands without its commit from now on. */
  stopMerge: () => Promise<void>;
  /** Another program goes to that branch. */
  switchTo: (branch: string) => Promise<void>;
  /** The sessions Rust sees from now on. */
  agents: (sessions: { state: string; worktreeId: string }[]) => Promise<void>;
  /** The uncommitted files from now on. */
  rows: (rows: Rows) => Promise<void>;
}

/** The commit that a merge here makes. */
export const MERGE_COMMIT = "7".padStart(40, "0");

/** A repository whose branches, stashes and uncommitted files move with the branch acts, in place of Rust and Git. */
export async function actingRepository(page: Page, { refs, rows = [], git = {}, aside, ...answers }: Partial<RepositoryAnswers> & { refs: ListedRefs; aside?: () => FoundAside; rows?: Rows; git?: GitAnswers }): Promise<ActingRepository> {
  const headHash = refs.head.hash;
  let now: { rows: Rows; head: string | null; operation: "merge" | null } = { rows, head: headHash, operation: null };
  const put = new Map<string, Rows>();
  const dropped = new Map<string, Stash>();
  const deleted = new Map<string, LocalBranch>();
  let leaves: Extract<BranchesDeleted, { kind: "deleted" }>["left"] = [];
  let leavesDeleted: { left: Extract<BranchesRestored, { kind: "restored" }>["left"]; until?: Promise<void> } = { left: [] };
  const refusals = new Map<BranchAct, BranchRefusal>();
  const failures = new Map<BranchAct, Acts[BranchAct]["code"]>();
  let popEnd: Partial<Extract<StashReturned, { kind: "returned" }>> = {};
  let ending: ((stash: string | null) => BranchSwitched) | null = null;
  let held: Promise<void> | null = null;
  let looks: Partial<MergeLooked> = {};
  let mergeEnd: (() => BranchMerged | Promise<BranchMerged>) | null = null;
  let merged: MergeToUndo | null = null;
  let undoneAs: MergeUndone | null = null;
  const pressed: Pressed[] = [];
  let made = 0;

  const changes = () => ({ ...(now.rows.length === 0 ? recordedChanges("nothing changed") : changesWith(now.rows)), head: now.head, operation: now.operation });
  const statusOf = (here: Here) => ({ branch: here.branch ?? here.head?.slice(0, 7), detached: here.branch === null, headHash: here.head, headShortHash: here.head?.slice(0, 7) ?? null });
  const here = (): Here => ({ branch: refs.head.kind === "detached" ? null : refs.head.name, head: now.head });

  await installGitBridge(page, { ...git, status: { ...git.status, ...statusOf(here()), changedCount: 0 } });
  await answerRepository(page, { ...answers, refs, changes: [changes()] });
  await page.addInitScript(() => {
    const held = window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, args?: unknown): Promise<unknown> }; __statusNow: object; __agentsNow: object; __stashesNow: Record<string, unknown> };
    held.__statusNow = {};
    held.__stashesNow = {};
    held.__agentsNow = { readSerial: 1, openWorktreeId: "main", sessions: [] };
    const below = held.__TAURI_INTERNALS__.invoke.bind(held.__TAURI_INTERNALS__);
    held.__TAURI_INTERNALS__.invoke = async (command, args) => {
      if (command === "git_agents_here") return held.__agentsNow;
      const stash = command === "git_repository_commit" ? held.__stashesNow[(args as { commit: string }).commit] : undefined;
      if (stash) return stash;
      const answer = await below(command, args);
      return command === "git_status" ? { ...(answer as object), ...held.__statusNow } : answer;
    };
  });
  const moved = async () => {
    await nowAnswers(page, changes());
    const files = Object.fromEntries([...put].map(([hash, held]) => [hash, commitLike(hash, { paths: held.map(({ path, added, removed }) => ({ path, oldPath: null, change: "modified", added, removed, secret: false })) } as never)]));
    await page.evaluate(({ status, files }) => {
      const held = window as unknown as { __statusNow: object; __stashesNow: object };
      Object.assign(held.__statusNow, status);
      held.__stashesNow = files;
    }, { status: statusOf(here()), files });
  };
  const keep = (message: string | null): string => {
    const hash = `57a5${(made += 1)}`.padEnd(40, "0");
    refs.stashes.unshift({ hash, message: message ?? "WIP", isNamed: message !== null, branch: here().branch, madeAt: new Date().toISOString() });
    put.set(hash, now.rows);
    now = { ...now, rows: [] };
    return hash;
  };
  const goTo = (name: string, hash: string) => {
    if (!refs.branches.some((branch) => branch.name === name)) refs.branches.push({ ...refs.branches[0]!, name, hash, upstream: null, openIn: null, openInWorktreeId: null, isCurrent: false });
    for (const branch of refs.branches) branch.isCurrent = branch.name === name;
    refs.head = { kind: "branch", name, hash };
    now = { ...now, head: hash };
  };
  const switched = async (branch: string, hash: string, way: "bring" | "stash"): Promise<BranchSwitched> => {
    const stash = way === "stash" && now.rows.length > 0 ? keep(here().branch) : null;
    const other = ending?.(stash) ?? null;
    ending = null;
    if (other === null || other.kind === "switched") goTo(branch, hash);
    await moved();
    await held;
    held = null;
    return other ?? { kind: "switched", branch, stash, isHookLeftOut: false, leftCommit: null, notWritten: [] };
  };
  const fake = <Name extends BranchAct>(act: Name, press: (input: Acts[Name]["input"]) => Promise<Acts[Name]["did"]>) => {
    let asked: Acts[Name]["input"];
    return {
      offer: (input: Acts[Name]["input"]) => {
        asked = input;
        const code = failures.get(act);
        failures.delete(act);
        if (code) return { refused: { code, class: "outside" as const, retry: { kind: "never" as const } } };
        const why = refusals.get(act);
        refusals.delete(act);
        return { shown: why ? { kind: "refused" as const, why } : { kind: "ready" as const } };
      },
      press: async () => {
        pressed.push({ act, input: asked } as Pressed);
        return [{ kind: "done" as const, target: "", did: await press(asked) }];
      },
    };
  };
  const standAt = async (hash: string) => {
    goTo(refs.head.kind === "detached" ? "" : refs.head.name, hash);
    refs.branches.find((branch) => branch.isCurrent)!.hash = hash;
    await moved();
  };
  const hashOf = (name: string) => refs.branches.find((branch) => branch.name === name)?.hash;
  await fakeOperations(page, {
    ...(aside ? { set_aside_found: aside } : {}),
    branch_switch: fake("branch_switch", ({ to, changes: way }) =>
      switched(to.branch, hashOf(to.branch) ?? refs.remotes.flatMap((remote) => remote.branches).find((branch) => branch.name === to.branch)!.hash, way)),
    merge_count: ({ from }: { from: MergeFrom }) => ({ here: here(), commit: hashOf(from.branch) ?? now.head!, commits: 7, leftFrom: "here", against: null, ...(looks.against ? { against: looks.against } : {}) }),
    merge_look: ({ from }: { from: MergeFrom }) => ({ here: here(), commit: hashOf(from.branch) ?? now.head!, commits: 7, brings: { kind: "merge", files: 25, conflicts: { total: 0, names: [] }, undecided: { total: 0, names: [] } }, against: null, ...looks }),
    merge_last: () => ({ merge: merged }),
    branch_merge: fake("branch_merge", async () => {
      const other = mergeEnd;
      mergeEnd = null;
      if (other) return await other();
      const [before, commit] = [now.head!, MERGE_COMMIT];
      merged = { branch: here().branch!, before, commit, against: null };
      await standAt(commit);
      return { kind: "merged", how: "merge", before, commit, elsewhere: null, files: 25, notWritten: [], kept: [] };
    }),
    merge_undo: fake("merge_undo", async ({ before }) => {
      merged = null;
      await standAt(before);
      return undoneAs ?? { kind: "undone", here: here(), notWritten: [] };
    }),
    branch_create: fake("branch_create", ({ name, start }) => (start.kind === "here" ? switched(name, now.head!, "bring") : switched(name, start.commit, start.changes))),
    branches_delete: fake("branches_delete", async ({ branches }) => {
      const left = leaves;
      leaves = [];
      const goes = branches.filter(({ name }) => !left.some((one) => one.name === name));
      for (const { name } of goes) deleted.set(name, refs.branches.find((branch) => branch.name === name)!);
      refs.branches = refs.branches.filter((branch) => !goes.some(({ name }) => name === branch.name));
      return { kind: "deleted", deleted: goes, left };
    }),
    branches_restore: fake("branches_restore", async ({ branches }) => {
      const { left, until } = leavesDeleted;
      leavesDeleted = { left: [] };
      await until;
      const back = branches.map(({ name }) => name).filter((name) => !left.some((one) => one.name === name));
      refs.branches.push(...back.map((name) => deleted.get(name)!));
      return { kind: "restored", restored: back, left };
    }),
    branch_rename: fake("branch_rename", async ({ branch, name, follow }): Promise<BranchRenamed> => {
      const renamed = refs.branches.find((each) => each.name === branch)!;
      const before = renamed.upstream?.kind === "held" ? renamed.upstream.name : null;
      const unfollowed = before?.endsWith(`/${branch}`) ? before.slice(0, -branch.length - 1) : null;
      if (unfollowed !== null) renamed.upstream = null;
      if (follow) renamed.upstream = { kind: "held", name: `${follow}/${name}`, hash: renamed.hash, apart: { ahead: 0, behind: 0 } };
      renamed.name = name;
      if (renamed.isCurrent) refs.head = { kind: "branch", name, hash: renamed.hash };
      return { kind: "renamed", branch: name, before: branch, unfollowed };
    }),
    stash_make: fake("stash_make", async ({ message }) => {
      const stash = keep(message ?? null);
      await moved();
      return { kind: "made", stash, left: [] };
    }),
    stash_return: fake("stash_return", async ({ stash }) => {
      now = { ...now, rows: put.get(stash) ?? [] };
      refs.stashes = refs.stashes.filter((each) => each.hash !== stash);
      await moved();
      const said = popEnd;
      popEnd = {};
      return { kind: "returned", kept: null, rewritten: [], ...said };
    }),
    stash_drop: fake("stash_drop", async ({ stash }) => {
      dropped.set(stash, refs.stashes.find((each) => each.hash === stash)!);
      refs.stashes = refs.stashes.filter((each) => each.hash !== stash);
      return { kind: "dropped", stash };
    }),
    stash_restore: fake("stash_restore", async ({ stash }) => {
      refs.stashes.unshift(dropped.get(stash)!);
      return { kind: "restored", stash };
    }),
  } as never);
  return {
    pressed,
    refuse: (act, why) => void refusals.set(act, why),
    fail: (act, code) => void failures.set(act, code),
    endPop: (as) => {
      popEnd = as;
    },
    holdSwitch: (until) => {
      held = until;
    },
    endSwitch: (as) => {
      ending = as;
    },
    mergeLooks: (as) => {
      looks = as;
    },
    endMerge: (as) => {
      mergeEnd = as;
    },
    endUndoMerge: (as) => {
      undoneAs = as;
    },
    leaveBranches: (left) => {
      leaves = left;
    },
    leaveDeleted: (left, until) => {
      leavesDeleted = { left, until };
    },
    stopMerge: async () => {
      now = { ...now, operation: "merge" };
      await moved();
    },
    switchTo: async (branch) => {
      goTo(branch, hashOf(branch)!);
      await moved();
    },
    agents: (sessions) =>
      page.evaluate((all) => {
        const held = window as unknown as { __agentsNow: { readSerial: number; sessions: unknown } };
        held.__agentsNow = { ...held.__agentsNow, readSerial: held.__agentsNow.readSerial + 1, sessions: all };
      }, sessions),
    rows: async (next) => {
      now = { ...now, rows: next };
      await moved();
    },
  };
}
