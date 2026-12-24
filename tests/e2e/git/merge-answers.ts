import { readFileSync } from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import type { GitRepositoryChanges } from "@/shared/lib/git/repository/changes";
import type { GitAbortAnswer, GitAbortQuestion, GitConflictLines, GitFinishAnswer, GitSettleAnswer, GitStopped } from "@/shared/lib/git/repository/merge";

/** Git's answers while an act is stopped, laid over those of the other files here. Shapes are those Rust recorded. */

type Recorded = { state: string; args: { path?: string }; answer: unknown };

function recorded(command: string): Recorded[] {
  return JSON.parse(readFileSync(path.join(process.cwd(), "tests/fixtures/git-screen", `${command}.json`), "utf8")) as Recorded[];
}
function answerOf(command: string, state: string): unknown {
  const found = recorded(command).find((each) => each.state === state);
  if (!found) throw new Error(`no recorded ${command} for "${state}"`);
  return structuredClone(found.answer);
}

export const stoppedAt = (state: string, more: Partial<GitStopped> = {}) => ({ ...(answerOf("git_stopped", state) as GitStopped), ...more });
export const settleComesTo = (state: string) => answerOf("git_conflict_settle", state) as GitSettleAnswer;
export const abortAsks = (state: string) => answerOf("git_merge_abort_ask", state) as GitAbortQuestion;
export const abortComesTo = (state: string) => answerOf("git_merge_abort", state) as GitAbortAnswer;
export const finishComesTo = (state: string) => answerOf("git_merge_finish", state) as GitFinishAnswer;
export const conflictLines = (state: string): GitConflictLines[] =>
  recorded("git_conflict_lines").filter((each) => each.state === state && each.answer !== null).map((each) => structuredClone(each.answer) as GitConflictLines);

export interface MergeAnswers {
  /** `null` until `stopsNow`. */
  stopped: GitStopped | null;
  lines?: GitConflictLines[];
  /** By path, or `"*"`. A file is settled as chosen when nothing is said. One a press, the last repeated. */
  settles?: Record<string, GitSettleAnswer[]>;
  asks?: GitAbortQuestion;
  aborts?: GitAbortAnswer;
  finishes?: { answer?: GitFinishAnswer; error?: string; untilStopped?: GitFinishAnswer };
  /** What the folder holds once the merge is over. */
  then?: GitRepositoryChanges;
  /** A picture, in base64, for both sides; without one a side has none to show. */
  picture?: { ours: string; theirs: string };
}

/** Call last: it answers what an act on the merge leaves for the reads of the other files here. */
export async function answerMerge(page: Page, answers: MergeAnswers): Promise<void> {
  await page.addInitScript((given: MergeAnswers) => {
    const held = window as unknown as {
      __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
      __repository: { changes: { operation: string | null }[]; calls: { command: string; args: unknown }[] };
      __merge: MergeAnswers;
    };
    const internals = held.__TAURI_INTERNALS__;
    const fallback = internals.invoke.bind(internals);
    const merge = structuredClone(given);
    held.__merge = merge;
    const replaced = new Map<number, string>();
    let stop: (() => void) | null = null;
    const isOver = () => {
      merge.stopped = null;
      if (merge.then) held.__repository.changes = [merge.then];
    };
    const settledAs = (at: string, settled: string | null) => {
      const { stopped } = merge;
      if (!stopped) return;
      for (const file of stopped.files) {
        if (file.path !== at) continue;
        file.settled = settled as typeof file.settled;
        file.stamp = `${at} ${settled}`;
      }
      stopped.ready = stopped.operation === "merge" && stopped.files.every((file) => file.settled !== null);
    };
    internals.invoke = async (command, args = {}) => {
      if (/^git_(conflict|merge)/.test(command)) held.__repository.calls.push({ command, args });
      const at = String(args.path);
      switch (command) {
        case "git_status":
          return { ...((await fallback(command, args)) as object), operation: merge.stopped?.operation ?? null };
        case "git_stopped":
          return structuredClone(merge.stopped);
        case "git_conflict_lines":
          return structuredClone(merge.lines?.find((each) => each.path === at) ?? null);
        case "git_conflict_image": {
          const picture = merge.picture?.[args.side as "ours" | "theirs"];
          if (!picture) throw "git-no-picture";
          return Uint8Array.from(atob(picture), (letter) => letter.charCodeAt(0)).buffer;
        }
        case "git_conflict_settle": {
          const queue = merge.settles?.[at] ?? merge.settles?.["*"] ?? [{ state: "settled", putBack: null }];
          const answer = queue.length > 1 ? queue.shift()! : queue[0]!;
          if (answer.state !== "settled") return structuredClone(answer);
          settledAs(at, { ours: "ours", theirs: "theirs", keep: "kept", delete: "deleted" }[args.choice as "ours"]!);
          if (answer.putBack !== null) replaced.set(answer.putBack, at);
          return structuredClone(answer);
        }
        case "git_put_back": {
          const answer = (await fallback(command, args)) as { state: string };
          const path = replaced.get(Number(args.putBack));
          if (path && answer.state === "back") settledAs(path, null);
          return answer;
        }
        case "git_merge_abort_ask":
          return structuredClone(merge.asks);
        case "git_merge_abort":
          if (merge.aborts?.state === "aborted") isOver();
          return structuredClone(merge.aborts);
        case "git_merge_finish": {
          const come = merge.finishes!;
          if (come.error) throw come.error;
          if (come.untilStopped) {
            await new Promise<void>((resolve) => (stop = resolve));
            return structuredClone(come.untilStopped);
          }
          if (come.answer?.state === "committed") isOver();
          return structuredClone(come.answer);
        }
        case "git_commit_stop":
          stop?.();
          return fallback(command, args);
        default:
          return fallback(command, args);
      }
    };
  }, answers);
}

/** What the next read of the merge says: a file edited in an editor, a merge that a terminal finished. */
export function mergeNow(page: Page, change: Partial<Pick<MergeAnswers, "stopped" | "lines" | "finishes" | "aborts">>): Promise<void> {
  return page.evaluate((next) => {
    Object.assign((window as unknown as { __merge: MergeAnswers }).__merge, next);
  }, change);
}
