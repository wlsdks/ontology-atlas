/**
 * Whether main's own whole runs let a release be cut from it. The release's gates read the runs of its own
 * tree and refuse a red one after hours of preparation; this asks main first, before anything is built.
 */
import { createGithub } from "../lib/landing/pr-land/github-cli.mjs";
import { MAIN_RUN_CHECKS, describeMainRun } from "../lib/landing/pr-land/main-health.mjs";

const WHOLE_RUNS = MAIN_RUN_CHECKS.filter((check) => check.wholeBrowserRun || check.wholeRustRun);

/**
 * `{ red, unread }`: a line for each whole run whose newest verdict on main is red and whose commit the
 * release holds (`holds(sha)`), also when the release holds the repair and no whole run has shown it yet;
 * and the names of those that could not be read, which the release's own gates still ask for.
 *
 * @param {{ repo: string, gh: (args: string[]) => { ok: boolean, output: string }, holds: (sha: string) => boolean, nowMs?: number }} input
 */
export function redWholeRuns({ repo, gh, holds, nowMs = Date.now() }) {
  const github = createGithub(repo, (args) => {
    const answer = gh(args[0] === "run" ? [...args, "--repo", repo] : args);
    return answer.ok ? answer.output : { failed: true, output: answer.output };
  });
  const found = { red: [], unread: [] };
  for (const check of WHOLE_RUNS) {
    const run = github.readMainRun(check.workflow, check.events, { fullBrowser: Boolean(check.wholeBrowserRun), wholeRustRun: Boolean(check.wholeRustRun) });
    if (!run) found.unread.push(check.name);
    else if (run.conclusion === "failure" && run.headSha && holds(run.headSha)) found.red.push(`${describeMainRun(check, run, nowMs)}\n  Once it is repaired: gh workflow run ${check.workflow} --repo ${repo} --ref main`);
  }
  return found;
}
