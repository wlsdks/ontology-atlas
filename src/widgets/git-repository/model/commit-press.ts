import { gitCommitChosen, gitCommitStop, type GitShownFile } from "@/shared/lib/git/repository/commit";
import { gitMergeFinish, type GitConflict } from "@/shared/lib/git/repository/merge";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { afterRest, holdFor } from "@/shared/lib/scheduling/delays";

import { changeNextCommit, nextCommitOf, type CommitRun, type CommitSaid, type PushStanding } from "./next-commit";
import { takenAlong } from "./others-at-stop";
import { pushBranch } from "./push-branch";
import { forgetRead } from "./read-files";
import { readRepository } from "./read-repository";

/**
 * A run that ends sooner shows no words of its own; words once shown stay long enough to read. A plain
 * commit ends after some 250 ms, so its words wait longer: they would come as it ends and hold the answer.
 */
const WORDS_AFTER_MS: Record<CommitRun["of"], number> = { commit: 300, merge: 200, push: 200 };
const WORDS_STAY_MS = 400;

/** Where a push of this branch goes, as the page showed it. */
export interface PushWay {
  branch: string | null;
  upstream: string | null;
  /** The remote has never seen this branch: the push creates its branch there and follows it. */
  isFirst: boolean;
}

function changeRun(vaultPath: string, change: Partial<CommitRun>): void {
  const { run } = nextCommitOf(vaultPath);
  if (run) changeNextCommit(vaultPath, { run: { ...run, ...change } });
}

/** Settles once the words of a run have been there to read, at once where it showed none. */
export async function wordsHaveStood(run: CommitRun | null): Promise<void> {
  const leftMs = run?.shownSinceMs == null ? 0 : run.shownSinceMs + WORDS_STAY_MS - Date.now();
  if (leftMs > 0) await new Promise<void>((resolve) => void holdFor(resolve, leftMs));
}

/** Runs one press at a time in a folder. Not tied to the screen: what it came to waits for whoever returns. */
async function runPress(vaultPath: string, start: Pick<CommitRun, "step" | "of" | "runsHooks" | "leftOut">, press: () => Promise<CommitSaid | null>): Promise<void> {
  if (nextCommitOf(vaultPath).run) return;
  changeNextCommit(vaultPath, { run: { ...start, sinceMs: Date.now(), shownSinceMs: null, outcome: null } });
  const cancelWords = afterRest(() => changeRun(vaultPath, { shownSinceMs: Date.now() }), WORDS_AFTER_MS[start.of]);
  const outcome = await press().catch((error: unknown): CommitSaid => {
    reportWebviewError("unhandledrejection", error);
    return { kind: "failed", error };
  });
  cancelWords();
  // The files are read again meanwhile, and shown with the answer once the words have stood.
  if (outcome) return changeRun(vaultPath, { outcome });
  await wordsHaveStood(nextCommitOf(vaultPath).run);
  changeNextCommit(vaultPath, { run: null });
}

async function push(vaultPath: string, head: string, { branch, upstream, isFirst }: PushWay): Promise<PushStanding> {
  try {
    if (branch === null) throw "push-state-changed";
    const answer = await pushBranch(vaultPath, { branch, head, upstream, isFirst });
    if (answer?.pushed) return { state: "done" };
    return { state: "failed", why: answer?.message ?? answer?.guidance ?? null };
  } catch (error) {
    reportWebviewError("unhandledrejection", error);
    return { state: "failed", why: error instanceof Error ? error.message : String(error) };
  }
}

/** Commits the files as they were shown, and pushes when that was asked and nothing else went in. */
export function commit(
  vaultPath: string,
  asked: { subject: string; description: string | null; files: readonly GitShownFile[]; leftOut: readonly string[]; runsHooks: boolean; pushesToo: boolean; way: PushWay },
): Promise<void> {
  const { way, runsHooks, leftOut, pushesToo, ...message } = asked;
  changeNextCommit(vaultPath, { said: null });
  return runPress(vaultPath, { step: "commit", of: "commit", runsHooks, leftOut }, async () => {
    const answer = await gitCommitChosen(vaultPath, { ...message, branch: way.branch });
    if (!answer) return null;
    const said = (standing: PushStanding): CommitSaid => ({ kind: "answered", answer, branch: way.branch, push: standing });
    if (answer.state === "committed") {
      const committed = new Set(message.files.map((file) => file.path));
      forgetRead(vaultPath, (path) => committed.has(path));
    }
    if (answer.state !== "committed" || !pushesToo) return said({ state: "unasked" });
    if (answer.alsoHeld.length > 0 || answer.stopped) return said({ state: "held" });
    changeRun(vaultPath, { step: "push" });
    return said(await push(vaultPath, answer.hash, way));
  });
}

/**
 * Sends the commit whose push was held back or refused, and what a pull laid on it: `head` as the bar
 * shows it. It goes to the branch the commit was made on; Git refuses while another is checked out.
 */
export function pushCommitted(vaultPath: string, head: string, way: Omit<PushWay, "branch">): Promise<void> {
  return runPress(vaultPath, { step: "push", of: "push", runsHooks: false, leftOut: [] }, async () => {
    const { said } = nextCommitOf(vaultPath);
    if (said?.kind !== "answered" || said.answer.state !== "committed") return said;
    return { ...said, push: await push(vaultPath, head, { ...way, branch: said.branch }) };
  });
}

/** Whether the merge's commit would take a file along that is not one of `named`. */
async function takesUnnamed(vaultPath: string, named: readonly string[]): Promise<boolean> {
  const now = await readRepository(vaultPath);
  // A merge that ended elsewhere is for the press itself to say.
  return now?.stopped ? !takenAlong(now)?.every((path) => named.includes(path)) : false;
}

/**
 * Commits a merge whose conflicts are settled as `files` showed them. `named` are the other files the page
 * said go in with it, `null` when it said so of all that is staged: one staged since stops the press once,
 * and `showAgain` brings its name.
 */
export function finishMerge(
  vaultPath: string,
  asked: { files: readonly GitConflict[]; named: readonly string[] | null; runsHooks: boolean; branch: string | null; showAgain: () => Promise<unknown> },
): Promise<void> {
  const files = asked.files.map(({ path, stamp }) => ({ path, stamp }));
  changeNextCommit(vaultPath, { notFinished: null });
  return runPress(vaultPath, { step: "commit", of: "merge", runsHooks: asked.runsHooks, leftOut: [] }, async () => {
    if (asked.named && (await takesUnnamed(vaultPath, asked.named))) {
      await asked.showAgain();
      return null;
    }
    const answer = await gitMergeFinish(vaultPath, files);
    if (answer?.state === "committed") {
      const committed = new Set([...files.map((file) => file.path), ...(asked.named ?? [])]);
      forgetRead(vaultPath, (path) => committed.has(path));
    }
    return answer && { kind: "answered", answer, branch: asked.branch, push: { state: "unasked" }, endsMerge: true };
  });
}

/** The answer comes from the commit itself: it may have been made by then. */
export function stopCommit(vaultPath: string): void {
  gitCommitStop(vaultPath).catch((error: unknown) => reportWebviewError("unhandledrejection", error));
}
