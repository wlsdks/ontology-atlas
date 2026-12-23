import { readFileSync } from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import type { GitRepositoryChanges } from "@/shared/lib/git/repository/changes";
import type { GitCommitAnswer } from "@/shared/lib/git/repository/commit";
import type { GitIdentity } from "@/shared/lib/git/repository/identity";
import type { GitStatusResult } from "@/shared/lib/git/tauri-git";

/** Git's answers to the presses of the Repository tab, laid over `answerRepository`. Shapes are those Rust recorded. */

type Recorded = { state?: string; args: Record<string, unknown>; answer: unknown };
const recorded = (command: string) =>
  JSON.parse(readFileSync(path.join(process.cwd(), "tests/fixtures/git-screen", `${command}.json`), "utf8")) as Recorded[];

/** The recorded answer of `git_commit_chosen` for one state, with a test's own files laid over it. */
export function commitAnswer(state: string, more: Record<string, unknown> = {}): GitCommitAnswer {
  const found = recorded("git_commit_chosen").find((each) => each.state === state);
  if (!found?.answer) throw new Error(`no recorded commit for "${state}"`);
  return { ...(structuredClone(found.answer) as object), ...more } as GitCommitAnswer;
}

/** A recorded answer of `git_identity`, chosen by what it says. */
export function identityWhere(says: Partial<GitIdentity>): GitIdentity {
  const found = recorded("git_identity")
    .map((each) => each.answer as GitIdentity | null)
    .find((answer) => answer && Object.entries(says).every(([key, value]) => answer[key as keyof GitIdentity] === value));
  if (!found) throw new Error(`no recorded identity with ${JSON.stringify(says)}`);
  return structuredClone(found);
}

export const recordedNameElsewhere = (why: "outside" | "variable" | "overruled") =>
  recorded("git_identity_set").map((each) => each.answer as { state: string; why?: string } | null).find((answer) => answer?.why === why)!;

export interface CommitAnswers {
  /** One a press, the last one repeated. */
  commits?: {
    answer?: GitCommitAnswer;
    error?: string;
    /** It runs until *Stop*, which brings `stopped`. */
    untilStopped?: GitCommitAnswer;
    /** How long its hooks run. */
    ms?: number;
    /** What the folder holds once it is over. */
    then?: GitRepositoryChanges;
    /** What `git_status` says differently from then on. */
    status?: Record<string, unknown>;
  }[];
  identity?: GitIdentity;
  /** The answer to setting a name; one that sets it when absent. */
  setName?: { answer?: unknown; error?: string };
  /** Why the name cannot be taken back. */
  undoNameError?: string;
}

/** Call after `answerRepository`. */
export async function answerCommits(page: Page, answers: CommitAnswers): Promise<void> {
  await page.addInitScript(({ commits, identity, setName, undoNameError }: CommitAnswers) => {
    type Call = { command: string; args: Record<string, unknown> };
    const held = window as unknown as {
      __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
      __repository: { changes: unknown[]; calls: Call[]; status: Record<string, unknown> };
    };
    const internals = held.__TAURI_INTERNALS__;
    const fallback = internals.invoke.bind(internals);
    const queue = [...(commits ?? [])];
    const made: object[] = [];
    /** What Git says of the branch by now; `statusNow` writes to it too. */
    const statusBecomes = (change: Record<string, unknown>) => void (held.__repository.status = { ...held.__repository.status, ...change });
    statusBecomes({});
    const onlyHere = () => (held.__repository.status.aheadHashes ?? []) as string[];
    let name = identity;
    let before = identity;
    let stop: (() => void) | null = null;
    internals.invoke = async (command, args = {}) => {
      if (/^git_(commit_|identity|push_only)/.test(command)) held.__repository.calls.push({ command, args });
      switch (command) {
        case "git_commit_chosen": {
          const next = queue.length > 1 ? queue.shift()! : queue[0]!;
          let answer = next.answer;
          if (next.untilStopped) {
            await new Promise<void>((resolve) => (stop = resolve));
            stop = null;
            answer = next.untilStopped;
          }
          if (next.ms) await new Promise((resolve) => setTimeout(resolve, next.ms));
          if (next.then) held.__repository.changes = [next.then];
          statusBecomes(next.status ?? {});
          if (next.error) throw next.error;
          if (answer?.state === "committed") {
            const base = (await fallback("git_repository_history", { from: null, skip: 0, query: null })) as { commits: object[] };
            made.unshift({ ...base.commits[0], hash: answer.hash, shortHash: answer.hash.slice(0, 8), subject: args.subject, merge: false, isoTime: new Date().toISOString() });
            statusBecomes({ ahead: 1, ...next.status, aheadHashes: [answer.hash, ...onlyHere()], headHash: answer.hash });
          }
          return structuredClone(answer);
        }
        case "git_push_only": {
          const answer = (await fallback(command, args)) as { pushed: boolean };
          if (answer.pushed) statusBecomes({ ahead: 0, aheadHashes: [] });
          return answer;
        }
        case "git_pull": {
          const answer = await fallback(command, args);
          // What the remote held lies over the commit now.
          if (onlyHere().length > 0) statusBecomes({ headHash: "9".repeat(40), aheadHashes: ["9".repeat(40), ...onlyHere()] });
          return answer;
        }
        case "git_commit_stop":
          stop?.();
          return true;
        case "git_repository_history": {
          const answer = (await fallback(command, args)) as { from: string; commits: object[] };
          return args.skip === 0 && args.query === null ? { ...answer, from: (made[0] as { hash: string } | undefined)?.hash ?? answer.from, commits: [...made, ...answer.commits] } : answer;
        }
        case "git_repository_commit": {
          const own = made.find((each) => (each as { hash: string }).hash === args.commit);
          const known = await fallback(command, args);
          if (!own || known) return known;
          const base = (await fallback("git_repository_history", { from: null, skip: 0, query: null })) as { commits: { hash: string }[] };
          return { ...((await fallback(command, { ...args, commit: base.commits[0]!.hash })) as object), ...own };
        }
        case "git_status":
          return { ...((await fallback(command, args)) as object), ...held.__repository.status };
        case "git_identity":
          return name ? structuredClone(name) : fallback(command, args);
        case "git_identity_set": {
          if (setName?.error) throw setName.error;
          if (setName?.answer) return setName.answer;
          before = name;
          name = { ...name!, name: String(args.name), email: String(args.email), source: "repository", draw: true };
          return { state: "set", undo: 1, identity: structuredClone(name) };
        }
        case "git_identity_undo":
          if (undoNameError) throw undoNameError;
          name = before;
          return structuredClone(name);
        default:
          return fallback(command, args);
      }
    };
  }, answers);
}

/** What `git_status` says from the next read on: another branch checked out in a terminal, a commit taken back. */
export function statusNow(page: Page, change: Partial<GitStatusResult>): Promise<void> {
  return page.evaluate((next) => {
    Object.assign((window as unknown as { __repository: { status: object } }).__repository.status, next);
  }, change);
}
