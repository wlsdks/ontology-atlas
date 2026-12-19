#!/usr/bin/env node
/**
 * The full-set gate of a release: the newest finished `Checks` run on the release commit, or a manual
 * one on its exact Git tree, that ran every lane must have concluded `success`. A push to `main` plans against the commit before it or
 * reuses a train's verdict, which tested only what that change could affect, so it never counts.
 *
 * A run counts when it ran the full set: a manual run whose title says so, or a scheduled run from
 * before schedules were retired (decision 9e98e3bf); `checks.yml`'s `run-name` titles a dispatch
 * with no `compare_to`. A run still going is waited
 * for up to `--wait-minutes`; a red, absent or partial-only history refuses and prints the command
 * that starts a full run on the release tag. No flag skips it.
 */
import { pathToFileURL } from "node:url";

import {
  failUnder,
  listWorkflowRuns,
  newestCountedRuns,
  parseGateArgs,
  readUntilSettled,
  rerunOrWaitStep,
} from "./release-run-gate.mjs";

const WORKFLOW = "checks.yml";
/** The `run-name` `checks.yml` gives a scheduled run and a dispatch with no `compare_to`. */
export const FULL_CHECKS_TITLE = "Checks: full set";

/** Whether a run of `checks.yml` ran every lane. */
export function isFullSetRun(run) {
  return run?.event === "schedule" || (run?.event === "workflow_dispatch" && run?.displayTitle === FULL_CHECKS_TITLE);
}

/**
 * @param {{ runs: Array<{ databaseId: number, status: string, conclusion: string, createdAt: string, event: string, displayTitle?: string, url?: string }> }} input
 * @returns {{ ok: boolean, state: 'success' | 'running' | 'red' | 'absent', run: object | null, message: string }}
 */
export function judgeFullChecksRuns({ runs }) {
  const { finished, running } = newestCountedRuns(runs, isFullSetRun);
  if (running && (!finished || Date.parse(running.createdAt) > Date.parse(finished.createdAt))) {
    return {
      ok: false,
      state: "running",
      run: running,
      message: `a full-set Checks run on this commit is still ${running.status}${running.url ? ` (${running.url})` : ""}.`,
    };
  }
  if (!finished) {
    return {
      ok: false,
      state: "absent",
      run: null,
      message: "no finished full-set Checks run exists on this commit; push runs test only what their change affects.",
    };
  }
  const where = finished.url ? ` (${finished.url})` : "";
  if (finished.conclusion !== "success") {
    return {
      ok: false,
      state: "red",
      run: finished,
      message: `the newest finished full-set Checks run on this commit concluded ${finished.conclusion}${where}.`,
    };
  }
  return { ok: true, state: "success", run: finished, message: `a full-set Checks run passed on this commit${where}.` };
}

/** The command that can turn a refused verdict green. */
export function nextStepFor({ verdict, repo, ref }) {
  return rerunOrWaitStep({ verdict, repo }) ?? `Start a full-set run with: gh workflow run ${WORKFLOW} --repo ${repo} --ref ${ref}`;
}

const fail = failUnder("release-full-checks");

async function main() {
  const options = parseGateArgs(process.argv.slice(2), fail);
  const fields = "databaseId,status,conclusion,createdAt,url,event,displayTitle";
  const [{ verdict }] = await readUntilSettled({
    read: () => [{
      verdict: judgeFullChecksRuns({
        runs: listWorkflowRuns({ repo: options.repo, workflow: WORKFLOW, sha: options.sha, tree: options.tree, fields, fail }),
      }),
    }],
    waitMinutes: options.waitMinutes,
    prefix: "release-full-checks",
  });
  if (verdict.ok) {
    console.log(`[release-full-checks] ${options.sha}: ${verdict.message}`);
    return;
  }
  const ref = options.tag || "<the release tag at this commit>";
  fail(
    `${options.sha}: ${verdict.message}\n  ${nextStepFor({ verdict, repo: options.repo, ref })}\n` +
      "A release ships only from a commit whose full Checks set passed; rerun this job once it is green.",
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await main();
}
