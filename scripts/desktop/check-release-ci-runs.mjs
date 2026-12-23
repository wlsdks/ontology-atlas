#!/usr/bin/env node
/**
 * The CI gate of a release: the newest finished `Checks`, `Windows x64 Beta Check` and `Linux App
 * Check` runs on the release commit must each have concluded `success`. The release
 * builds and tests the artifact; the code's tests ran on this commit before the tag, so the release
 * reads their verdict instead of running them again (`docs/records/decisions/2026-11-30-release-reads-ci-verdicts-2b2600a6-f317-4dc5-9291-04ad46bb220e.md`).
 *
 * A manual run on another commit with the release's exact Git tree counts like one on the commit
 * (`--tree`, `release-run-gate.mjs`).
 *
 * Only runs this repository started count, as in `desktop:release-browser-gate`. `Checks` counts its
 * push runs; a push runs only its affected lanes, so `check-release-full-checks.mjs` separately
 * requires a full-set run on the commit. The Linux lane checks the whole app crate on every run.
 * While a counted run is still going the gate waits for it, up to `--wait-minutes`.
 */
import { pathToFileURL } from "node:url";

import {
  failUnder,
  listWorkflowRuns,
  newestCountedRuns,
  parseGateArgs,
  readUntilSettled,
  rerunOrWaitStep,
} from "../desktop-release/release-run-gate.mjs";

/** Each workflow whose verdict a release needs, and the events whose runs speak for the whole workflow. */
export const RELEASE_CI_WORKFLOWS = Object.freeze([
  Object.freeze({ file: "checks.yml", label: "Checks", events: new Set(["push"]) }),
  Object.freeze({
    file: "windows-beta-check.yml",
    label: "Windows x64 Beta Check",
    // A push tests only the crates its change selects; a manual run selects every crate.
    events: new Set(["workflow_dispatch"]),
  }),
  Object.freeze({
    file: "linux-check.yml",
    label: "Linux App Check",
    // Every run checks the whole app crate, so a push that reused a passing run of its tree carries
    // that verdict; a commit its path filter skipped needs a manual run.
    events: new Set(["push", "workflow_dispatch"]),
  }),
]);

/**
 * @param {{ runs: Array<{ databaseId: number, status: string, conclusion: string, createdAt: string, url?: string, event: string }>, workflow: { label: string, events: Set<string> } }} input
 * @returns {{ ok: boolean, state: 'success' | 'running' | 'red' | 'absent', run: object | null, message: string }}
 */
export function judgeWorkflowRuns({ runs, workflow }) {
  const { finished, running } = newestCountedRuns(runs, (run) => workflow.events.has(run?.event));
  if (!finished) {
    if (running) {
      return {
        ok: false,
        state: "running",
        run: running,
        message: `${workflow.label} on this commit is still ${running.status}${running.url ? ` (${running.url})` : ""}.`,
      };
    }
    return { ok: false, state: "absent", run: null, message: `no finished ${workflow.label} run exists on this commit.` };
  }
  const where = finished.url ? ` (${finished.url})` : "";
  if (finished.conclusion !== "success") {
    return {
      ok: false,
      state: "red",
      run: finished,
      message: `the newest finished ${workflow.label} run on this commit concluded ${finished.conclusion}${where}.`,
    };
  }
  return { ok: true, state: "success", run: finished, message: `${workflow.label} passed on this commit${where}.` };
}

/**
 * The command that can turn a refused verdict green. A red run is rerun in place, which keeps the event
 * that made it count; a manual run is offered only where the gate counts one.
 *
 * @param {{ workflow: { file: string, events: Set<string> }, verdict: { state: string, run: { databaseId?: number, url?: string } | null }, repo: string, ref: string }} input
 */
export function nextStepFor({ workflow, verdict, repo, ref }) {
  const step = rerunOrWaitStep({ verdict, repo });
  if (step) return step;
  if (workflow.events.has("workflow_dispatch")) {
    return `Start a run with: gh workflow run ${workflow.file} --repo ${repo} --ref ${ref}`;
  }
  return "Wait for the push run on this commit; a manual run of this workflow does not count.";
}

const fail = failUnder("release-ci-runs");

async function main() {
  const options = parseGateArgs(process.argv.slice(2), fail);
  const fields = "databaseId,status,conclusion,createdAt,url,event";
  const verdicts = await readUntilSettled({
    read: () => RELEASE_CI_WORKFLOWS.map((workflow) => ({
      workflow,
      verdict: judgeWorkflowRuns({
        runs: listWorkflowRuns({ repo: options.repo, workflow: workflow.file, sha: options.sha, tree: options.tree, event: workflow.events.size === 1 ? [...workflow.events][0] : "", fields, fail }),
        workflow,
      }),
    })),
    waitMinutes: options.waitMinutes,
    prefix: "release-ci-runs",
  });
  const refused = verdicts.filter(({ verdict }) => !verdict.ok);
  for (const { verdict } of verdicts.filter(({ verdict }) => verdict.ok)) {
    console.log(`[release-ci-runs] ${options.sha}: ${verdict.message}`);
  }
  if (refused.length === 0) return;
  const ref = options.tag || "<the release tag at this commit>";
  fail(
    refused
      .map(({ workflow, verdict }) =>
        `${options.sha}: ${verdict.message}\n  ${nextStepFor({ workflow, verdict, repo: options.repo, ref })}`,
      )
      .join("\n") + "\nA release ships only from a commit whose CI passed; rerun this job once the runs are green.",
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await main();
}
