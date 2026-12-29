#!/usr/bin/env node
/**
 * The CI gate of a release: the newest finished `Rust Checks` runs on the release commit, one for
 * Windows and Linux and one for macOS, must have concluded `success`. The release
 * builds and tests the artifact; the code's tests ran on this commit before the tag, so the release
 * reads their verdict instead of running them again (`docs/records/decisions/2026-11-30-release-reads-ci-verdicts-2b2600a6-f317-4dc5-9291-04ad46bb220e.md`).
 *
 * A manual run on another commit with the release's exact Git tree counts like one on the commit
 * (`--tree`, `release-run-gate.mjs`), and so does one on an older commit when only browser specs and
 * other workflows, which no crate reads, changed since.
 *
 * Only runs this repository started count, as in `desktop:release-browser-gate`. `Checks` has a gate of
 * its own, `check-release-full-checks.mjs`: a full-set run holds every lane one of main's hourly runs
 * plans, and those need not have run on the release commit.
 * While a counted run is still going the gate waits for it, up to `--wait-minutes`.
 */

import {
  failUnder,
  listRunJobs,
  listWorkflowRuns,
  newestCountedRuns,
  parseGateArgs,
  readUntilSettled,
  rerunOrWaitStep,
} from "../desktop-release/release-run-gate.mjs";
import { UNTOUCHED_BY } from "../desktop-release/later-changes.mjs";
import { WHOLE_RUN_EVENTS, speaksFor } from "./whole-rust-run.mjs";

const RUST_CHECKS = "windows-beta-check.yml";
/** One verdict for the systems a release checks in one run. */
const rustChecksOf = (label, systems) => Object.freeze({
  file: RUST_CHECKS,
  label: `Rust Checks (${label})`,
  events: new Set(WHOLE_RUN_EVENTS),
  counts: (run, jobsOf) => speaksFor(run, jobsOf, systems),
  // A branch or a tag names the systems it asks for (`scripts/ci/rust-impact.mjs`).
  inputs: Object.freeze([`systems=${systems.join(" ")}`]),
  isHarmless: UNTOUCHED_BY.rustTests,
});

/** macOS stands alone, because its runner is asked for only after everything else passed. */
export const RUST_WITHOUT_MAC = rustChecksOf("Windows and Linux", ["windows", "linux"]);
export const RUST_ON_MAC = rustChecksOf("macOS", ["macos"]);
export const RELEASE_CI_WORKFLOWS = Object.freeze([RUST_WITHOUT_MAC, RUST_ON_MAC]);

/**
 * @param {{ runs: Array<{ databaseId: number, status: string, conclusion: string, createdAt: string, url?: string, event: string }>, workflow: { label: string, events: Set<string>, counts?: Function }, jobsOf?: (id: number) => object[] }} input
 * @returns {{ ok: boolean, state: 'success' | 'running' | 'red' | 'absent', run: object | null, message: string }}
 */
export function judgeWorkflowRuns({ runs, workflow, jobsOf }) {
  const counts = (run) => workflow.events.has(run?.event) && (workflow.counts?.(run, jobsOf) ?? true);
  const { finished, running } = newestCountedRuns(runs, counts);
  if (!finished) {
    if (running) {
      return {
        ok: false,
        state: "running",
        run: running,
        message: `${workflow.label} on this commit is still ${running.status}${running.url ? ` (${running.url})` : ""}.`,
      };
    }
    // GitHub keeps one waiting run of a group: a newer one ends it before it started a job.
    const replaced = runs.filter((run) => run?.conclusion === "cancelled" && counts(run))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0] ?? null;
    const why = replaced ? `the ${workflow.label} run on this commit was cancelled before it gave a verdict (${replaced.url ?? replaced.databaseId})` : `no finished ${workflow.label} run exists on this commit`;
    return { ok: false, state: "absent", run: replaced, message: `${why}.` };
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

/** The `-f` flags of a dispatch, as a person types them. */
export const inputFlags = (inputs = []) => inputs.map((input) => ` -f "${input}"`).join("");

/**
 * The command that can turn a refused verdict green. A red run is rerun in place, which keeps the event
 * that made it count, and so is one a newer run replaced while it waited.
 *
 * @param {{ workflow: { file: string, events: Set<string> }, verdict: { state: string, run: { databaseId?: number, url?: string } | null }, repo: string, ref: string }} input
 */
export function nextStepFor({ workflow, verdict, repo, ref }) {
  const step = rerunOrWaitStep({ verdict, repo });
  if (step) return step;
  if (verdict.run?.databaseId) return `Rerun it with: gh run rerun ${verdict.run.databaseId} --repo ${repo}`;
  return `Start a run with: gh workflow run ${workflow.file} --repo ${repo} --ref ${ref}${inputFlags(workflow.inputs)}`;
}

const fail = failUnder("release-ci-runs");

async function main() {
  const options = parseGateArgs(process.argv.slice(2), fail);
  const fields = "databaseId,status,conclusion,createdAt,url,event";
  const verdicts = await readUntilSettled({
    read: () => RELEASE_CI_WORKFLOWS.map((workflow) => ({
      workflow,
      verdict: judgeWorkflowRuns({
        runs: listWorkflowRuns({ repo: options.repo, workflow: workflow.file, sha: options.sha, tree: options.tree, fields, fail, isHarmless: workflow.isHarmless }),
        workflow,
        jobsOf: (id) => listRunJobs({ repo: options.repo, id, fail }),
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

if (import.meta.main) {
  await main();
}
