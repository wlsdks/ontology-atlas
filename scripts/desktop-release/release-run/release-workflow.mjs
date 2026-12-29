/** Dispatching the release workflow and finding its run, for `desktop:release` and `desktop:release-run`. */
import { ghBin } from "../release-status/command-runners.mjs";
import { sleep } from "./programs.mjs";

export const RELEASE_WORKFLOW = "release-macos.yml";
/** A dispatched run's `createdAt` may trail the local clock by this much and still be ours. */
const DISPATCH_CLOCK_SKEW_MS = 2 * 60 * 1000;

/** The run's title, which names its tag: a release runs main's head, not the tag's commit. */
export const releaseRunTitle = (tag) => `Release Desktop ${tag}`;

export function dispatchRelease({ run }, { repo, ref, tag, workflow = RELEASE_WORKFLOW }) {
  run(ghBin(), ["workflow", "run", workflow, "--repo", repo, "--ref", ref, "-f", `tag=${tag}`]);
}

/** The runs a person dispatched from `ref` under `title`, newest first. */
export function listDispatchedRuns({ run, fail }, { repo, ref, workflow, title }) {
  const runs = run(ghBin(), [
    "run", "list", "--repo", repo, "--workflow", workflow, "--event", "workflow_dispatch", "--branch", ref, "--limit", "20",
    "--json", "databaseId,displayTitle,headBranch,status,conclusion,url,headSha,event,workflowName,createdAt",
  ], { parseJson: true });
  if (!Array.isArray(runs)) return fail("gh run list did not return an array.");
  return runs
    .filter((candidate) => candidate?.event === "workflow_dispatch" && candidate?.headBranch === ref && candidate?.displayTitle === title && candidate?.databaseId)
    .toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

/** The run dispatched at `dispatchedAt`, once GitHub lists it. */
export function findDispatchedRun(io, options, { workflow, title, describe, dispatchedAt }) {
  const { repo, ref, attempts, intervalMs } = options;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const found = listDispatchedRuns(io, { repo, ref, workflow, title })
      .find(({ createdAt }) => Date.parse(createdAt ?? "") >= dispatchedAt - DISPATCH_CLOCK_SKEW_MS);
    if (found) return found;
    if (attempt < attempts) {
      io.note(`waiting for ${workflow} workflow_dispatch run for ${describe}; attempt ${attempt}/${attempts}`);
      sleep(intervalMs);
    }
  }
  return io.fail(
    `no ${workflow} workflow_dispatch run appeared for ${repo} ${describe} after ${attempts} attempts. Check that the tag exists remotely and the workflow was dispatched from protected ref ${ref}.`,
  );
}

/** A release runs from the protected ref's head, so its run is found by title and time. */
export function findReleaseRun(io, options, dispatchedAt) {
  const { workflow = RELEASE_WORKFLOW, tag } = options;
  return findDispatchedRun(io, options, { workflow, title: releaseRunTitle(tag), describe: tag, dispatchedAt });
}
