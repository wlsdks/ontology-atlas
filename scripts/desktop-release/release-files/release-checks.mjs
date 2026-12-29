/**
 * Every run a release of one commit reads, each with how it is judged and how it is started, in two
 * stages: what needs no macOS runner, and what does. Each verdict is the release's own code's
 * (`require-green-ci`, `find-release-files`), on the commit and on its exact Git tree.
 */
import { spawnSync } from "node:child_process";

import { RUST_ON_MAC, RUST_WITHOUT_MAC, inputFlags, judgeWorkflowRuns } from "../../desktop/check-release-ci-runs.mjs";
import { BROWSER_SUITE_IGNORES, WHOLE_RUN_TITLE, judgeBrowserRuns } from "../check-release-browser-gate.mjs";
import { isFullSetRun, judgeFullChecksRuns } from "../check-release-full-checks.mjs";
import { UNANSWERED, listRunJobs, listWorkflowRuns, newestCountedRuns } from "../release-run-gate.mjs";
import { choosePair, readBuilds } from "./find-release-files.mjs";
import { BUILDS, ghJson, isAboutToRerun, readRun } from "./release-files.mjs";

const refuse = (message) => {
  throw Object.assign(new Error(message), { unanswered: UNANSWERED.test(message) });
};

/** One workflow's runs on the commit and its tree; throws when GitHub did not answer with a list. */
function listRuns({ repo, sha, tree }, workflow, isHarmless = null) {
  const runs = listWorkflowRuns({ repo, workflow, sha, tree, isHarmless, fail: refuse });
  return Array.isArray(runs) ? runs : refuse(`the runs of ${workflow} are no list`);
}

const going = (message) => ({ ok: false, state: "running", run: null, message });

/**
 * The verdict to act on. The gates read the newest finished run, which must refuse a publish; here a run
 * started after a red one, or a red one that is about to start again, is still to come.
 */
function orStillToCome(verdict, { repo, runs, counts }) {
  const { running } = newestCountedRuns(runs, counts);
  const isNewer = running && Date.parse(running.createdAt) >= Date.parse(verdict.run?.createdAt ?? 0);
  if (!verdict.ok && isNewer) return going(`${running.displayTitle || "a newer run"} is ${running.status}${running.url ? ` (${running.url})` : ""}.`);
  if (verdict.state === "red" && isAboutToRerun(repo, readRun(repo, verdict.run.databaseId))) {
    return going(`a job of run ${verdict.run.databaseId} got no runner and is asked for again.`);
  }
  return verdict;
}

const fullChecks = (target) => ({
  file: "checks.yml",
  judge: () => {
    const runs = listRuns(target, "checks.yml");
    return orStillToCome(judgeFullChecksRuns({ runs }), { ...target, runs, counts: isFullSetRun });
  },
});

const browserSuite = (target) => ({
  file: "e2e.yml",
  judge: () => {
    const runs = listRuns(target, "e2e.yml", BROWSER_SUITE_IGNORES);
    const artifactsOf = (id) => (ghJson(["api", `repos/${target.repo}/actions/runs/${id}/artifacts?per_page=100`]).artifacts ?? []).map(({ name }) => name);
    return orStillToCome(judgeBrowserRuns({ runs, artifactsOf }), { ...target, runs, counts: (run) => run?.displayTitle === WHOLE_RUN_TITLE });
  },
});

/**
 * What the pull request's own run says, so a red one is known before a macOS runner is asked for. Its
 * landing needs that run; none at all is no fault here, since the landing starts one.
 */
const pullRequestRuns = ({ repo, sha }) => ({
  file: "the pull request's own checks",
  judge: () => {
    const { workflow_runs: runs } = ghJson(["api", `repos/${repo}/actions/runs?event=pull_request&head_sha=${sha}&per_page=100`]);
    const newest = new Map(runs.toSorted((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)).map((run) => [run.workflow_id, run]));
    const unfinished = [...newest.values()].find((run) => run.status !== "completed" || isAboutToRerun(repo, run));
    const red = [...newest.values()].find((run) => ["failure", "timed_out", "startup_failure"].includes(run.conclusion) && run !== unfinished);
    if (red) return { ok: false, state: "red", run: { databaseId: red.id }, message: `${red.name} of the pull request concluded ${red.conclusion} (${red.html_url}).` };
    if (unfinished) return going(`${unfinished.name} of the pull request is still going (${unfinished.html_url}).`);
    return { ok: true, state: "success", run: null, message: "the pull request has no red run." };
  },
});

const rustChecks = (target, workflow) => ({
  file: workflow.file,
  inputs: workflow.inputs,
  judge: () => {
    const runs = listRuns(target, workflow.file, workflow.isHarmless);
    const jobsOf = (id) => listRunJobs({ repo: target.repo, id, fail: refuse });
    return orStillToCome(judgeWorkflowRuns({ runs, workflow, jobsOf }), { ...target, runs, counts: (run) => workflow.counts(run, jobsOf) });
  },
});

/** A failed build of this very tree is red, so it is named and not repeated; one of an older tree is history. */
const releaseFiles = (target, name) => ({
  file: BUILDS[name].file,
  judge: () => {
    const builds = readBuilds(target);
    const pair = choosePair({ ...builds, ...target });
    const { run, going: building } = pair[name];
    if (run) return { ok: true, state: "success", run, message: `run ${run.id} built what this release ships.` };
    if (building) return going(`run ${building.id} is building what this release ships (${building.html_url ?? building.status}).`);
    const [newest] = builds.runsOf(BUILDS[name])
      .filter((one) => one.head_commit?.tree_id === target.tree)
      .toSorted((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    const hasFailed = newest?.status === "completed" && !["success", "cancelled"].includes(newest.conclusion);
    if (hasFailed) return { ok: false, state: "red", run: { databaseId: newest.id }, message: `run ${newest.id} of ${BUILDS[name].file} concluded ${newest.conclusion} (${newest.html_url}).` };
    return { ok: false, state: "absent", run: null, message: `no run of ${BUILDS[name].file} built this tree.` };
  },
});

/** The stages in their order. A macOS runner is the scarcest, so nothing asks for one until all else is green. */
export const stagesOf = (target) => [
  { name: "what needs no macOS runner", checks: [pullRequestRuns(target), fullChecks(target), browserSuite(target), rustChecks(target, RUST_WITHOUT_MAC), releaseFiles(target, "windowsAndLinux")] },
  { name: "what needs one", checks: [rustChecks(target, RUST_ON_MAC), releaseFiles(target, "macos")] },
];

/** Dispatches the check's workflow on the ref; throws with the command to type when GitHub refuses. */
export function startCheck({ file, inputs = [] }, { repo, ref }) {
  const result = spawnSync(process.env.OATLAS_GH_BIN || "gh", ["workflow", "run", file, "--repo", repo, "--ref", ref, ...inputs.flatMap((input) => ["-f", input])], { encoding: "utf8" });
  if (result.error || result.status !== 0) {
    throw new Error(`could not start ${file} on ${ref}: ${(result.error?.message ?? (result.stderr || result.stdout)).trim()}\nStart it yourself, then run this again: gh workflow run ${file} --repo ${repo} --ref ${ref}${inputFlags(inputs)}`);
  }
}
