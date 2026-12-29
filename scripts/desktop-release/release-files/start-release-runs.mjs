/**
 * Starts the runs a release reads and its files do not have yet, for the tag (`desktop:release-run`) or
 * for the version branch before its merge (`desktop:release-prepare`). Each is judged by the gate's own
 * code on the commit and on its exact Git tree, and only an absent run is started. A problem is
 * reported, never fatal, since the release job itself refuses.
 */
import { spawnSync } from "node:child_process";

import { RELEASE_CI_WORKFLOWS, inputFlags, judgeWorkflowRuns, nextStepFor as nextCiStepFor } from "../../desktop/check-release-ci-runs.mjs";
import { WHOLE_RUN_TITLE, judgeBrowserRuns } from "../check-release-browser-gate.mjs";
import { judgeFullChecksRuns, nextStepFor as nextFullChecksStepFor } from "../check-release-full-checks.mjs";
import { listRunJobs, listWorkflowRuns } from "../release-run-gate.mjs";

const BROWSER_WORKFLOW = "e2e.yml";
const CHECKS_WORKFLOW = "checks.yml";

function gh(args) {
  const result = spawnSync(process.env.OATLAS_GH_BIN || "gh", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const ok = !result.error && result.status === 0;
  return { ok, output: (ok ? result.stdout : (result.error?.message ?? (result.stderr || result.stdout))).trim() };
}

/** Dispatches `file` on `ref` and says so; true when GitHub accepted it. */
export function startRun({ repo, ref, prefix, file, then, inputs = [] }) {
  const started = gh(["workflow", "run", file, "--repo", repo, "--ref", ref, ...inputs.flatMap((input) => ["-f", input])]);
  console.log(
    started.ok
      ? `[${prefix}] started ${file} on ${ref}; ${then}`
      : `[${prefix}] could not start ${file} on ${ref}: ${started.output}\n` +
          `[${prefix}] start it yourself: gh workflow run ${file} --repo ${repo} --ref ${ref}${inputFlags(inputs)}`,
  );
  return started.ok;
}

const refuse = (message) => {
  throw new Error(message);
};

/** What `read` answers, or null when GitHub did not. */
function orNull(read) {
  try {
    return read();
  } catch {
    return null;
  }
}

/** One workflow's runs on the commit and its tree; throws when GitHub did not answer with a list. */
function listRuns({ repo, sha, tree }, workflow, isHarmless = null) {
  const runs = listWorkflowRuns({ repo, workflow, sha, tree, isHarmless, fields: "databaseId,status,conclusion,createdAt,url,event,displayTitle", fail: refuse });
  return Array.isArray(runs) ? runs : refuse(`the runs of ${workflow} are no list`);
}

/**
 * The CI runs the release job `require-green-ci` reads: main's own checks are neither a full-set
 * Checks run nor a whole Windows check, and the job refuses a commit without them. A second dispatch on
 * one ref would cancel a run still going, so a running one is left alone.
 */
export function startMissingGateRuns(target) {
  const { repo, ref, prefix } = target;
  const gates = [
    { file: CHECKS_WORKFLOW, judge: (runs) => judgeFullChecksRuns({ runs }), nextStep: nextFullChecksStepFor },
    ...RELEASE_CI_WORKFLOWS.map((workflow) => ({
      file: workflow.file,
      inputs: workflow.inputs,
      isHarmless: workflow.isHarmless,
      judge: (runs) => judgeWorkflowRuns({ runs, workflow, jobsOf: (id) => listRunJobs({ repo, id, fail: refuse }) }),
      nextStep: (input) => nextCiStepFor({ ...input, workflow }),
    })),
  ];
  for (const { file, inputs, isHarmless, judge, nextStep } of gates) {
    const verdict = orNull(() => judge(listRuns(target, file, isHarmless)));
    if (!verdict) {
      console.log(`[${prefix}] could not read ${file} runs on ${ref}; if it has none, start one: gh workflow run ${file} --repo ${repo} --ref ${ref}${inputFlags(inputs)}`);
      continue;
    }
    if (verdict.state === "red") console.log(`[${prefix}] ${verdict.message} ${nextStep({ verdict, repo, ref })}`);
    else if (verdict.state !== "absent") console.log(`[${prefix}] not starting ${file} on ${ref}: ${verdict.message}`);
    else startRun({ ...target, file, inputs, then: "the release waits for it" });
  }
}

const artifactsOf = (repo) => (id) => {
  const listed = gh(["api", `repos/${repo}/actions/runs/${id}/artifacts?per_page=100`, "--jq", ".artifacts[].name"]);
  return listed.ok ? listed.output.split("\n").filter(Boolean) : [];
};

/**
 * The whole browser suite. A stable release refuses to publish without a whole green run; a beta does
 * not wait for it. A standing green verdict is left alone: a second run only spends the runners the
 * release jobs need, and a flake in it would become the newest verdict and refuse the publish the
 * first run allowed.
 */
export function startBrowserSuite(target) {
  const { repo, ref, prefix } = target;
  const runs = orNull(() => listRuns(target, BROWSER_WORKFLOW));
  const verdict = runs ? judgeBrowserRuns({ runs, artifactsOf: artifactsOf(repo) }) : null;
  if (verdict?.ok || (verdict?.state === "running" && verdict.run?.displayTitle === WHOLE_RUN_TITLE)) {
    console.log(`[${prefix}] not starting ${BROWSER_WORKFLOW} on ${ref}: ${verdict.message}`);
    return;
  }
  startRun({ ...target, file: BROWSER_WORKFLOW, then: "a stable release of this commit publishes only once it is green" });
}

/**
 * The verdicts of the full-set Checks run and the whole browser suite, which end long before the Rust
 * run does. One that was just started is not listed at once, so an absent one counts as going.
 */
export function readEarlyVerdicts(target) {
  const { repo } = target;
  const verdicts = [
    judgeFullChecksRuns({ runs: listRuns(target, CHECKS_WORKFLOW) }),
    judgeBrowserRuns({ runs: listRuns(target, BROWSER_WORKFLOW), artifactsOf: artifactsOf(repo) }),
  ];
  return verdicts.map((verdict) => ({ verdict: verdict.state === "absent" ? { ...verdict, state: "running" } : verdict }));
}
