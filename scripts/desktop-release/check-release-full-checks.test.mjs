import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { FULL_CHECKS_TITLE, isFullSetRun, judgeFullChecksRuns, nextStepFor } from "./check-release-full-checks.mjs";

const sha = "e".repeat(40);
const run = (databaseId, createdAt, status, conclusion, event, displayTitle = "chore(release): v9.9.9") => ({
  databaseId,
  createdAt,
  status,
  conclusion,
  event,
  displayTitle,
  url: `https://github.test/runs/${databaseId}`,
});

test("only a nightly run and a manual run titled as the full set count", () => {
  assert.equal(isFullSetRun(run(1, "", "completed", "success", "schedule")), true);
  assert.equal(isFullSetRun(run(2, "", "completed", "success", "workflow_dispatch", FULL_CHECKS_TITLE)), true);
  assert.equal(isFullSetRun(run(3, "", "completed", "success", "workflow_dispatch", "Checks")), false, "a dispatch compared with a branch");
  assert.equal(isFullSetRun(run(4, "", "completed", "success", "repository_dispatch")), false, "a run of main reuses or plans an affected set");
  assert.equal(isFullSetRun(run(5, "", "completed", "success", "pull_request", FULL_CHECKS_TITLE)), false);
});

test("a green run of main alone is refused, with the dispatch that starts a full run", () => {
  const verdict = judgeFullChecksRuns({ runs: [run(1, "2026-12-11T10:00:00Z", "completed", "success", "repository_dispatch")] });
  assert.deepEqual([verdict.ok, verdict.state], [false, "absent"]);
  assert.equal(
    nextStepFor({ verdict, repo: "owner/name", ref: "v9.9.9" }),
    "Start a full-set run with: gh workflow run checks.yml --repo owner/name --ref v9.9.9",
  );
});

test("the newest finished full run decides, and a newer full run still going is waited for", () => {
  const green = run(1, "2026-12-11T10:00:00Z", "completed", "success", "workflow_dispatch", FULL_CHECKS_TITLE);
  const red = run(2, "2026-12-11T11:00:00Z", "completed", "failure", "schedule");
  assert.deepEqual([judgeFullChecksRuns({ runs: [green] }).ok, judgeFullChecksRuns({ runs: [green] }).run.databaseId], [true, 1]);
  const refused = judgeFullChecksRuns({ runs: [green, red] });
  assert.equal(refused.state, "red");
  assert.equal(nextStepFor({ verdict: refused, repo: "owner/name", ref: "v9.9.9" }), "Rerun its failed jobs with: gh run rerun 2 --failed --repo owner/name");
  const going = run(3, "2026-12-11T12:00:00Z", "in_progress", "", "workflow_dispatch", FULL_CHECKS_TITLE);
  assert.equal(judgeFullChecksRuns({ runs: [red, going] }).state, "running");
  const cancelled = run(4, "2026-12-11T12:30:00Z", "completed", "cancelled", "schedule");
  assert.equal(judgeFullChecksRuns({ runs: [green, cancelled] }).ok, true, "a cancelled run carries no verdict");
});

test("the command refuses a commit with only a run of main and prints the dispatch", () => {
  const dir = mkdtempSync(join(tmpdir(), "release-full-checks-"));
  try {
    const gh = join(dir, "gh");
    writeFileSync(
      gh,
      `#!/usr/bin/env node
process.stdout.write(JSON.stringify([{ databaseId: 1, status: "completed", conclusion: "success", createdAt: "2026-12-11T10:00:00Z", event: "repository_dispatch", displayTitle: "x" }]));
`,
    );
    chmodSync(gh, 0o755);
    const result = spawnSync(
      process.execPath,
      ["scripts/desktop-release/check-release-full-checks.mjs", `--sha=${sha}`, "--tag=v9.9.9", "--repo=owner/name"],
      { encoding: "utf8", env: { ...process.env, OATLAS_GH_BIN: gh } },
    );
    assert.equal(result.status, 1);
    assert.match(result.stderr, /no finished full-set Checks run/);
    assert.match(result.stderr, /gh workflow run checks\.yml --repo owner\/name --ref v9\.9\.9/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the release workflow runs this gate in the job staging waits for", () => {
  const release = readFileSync(join(process.cwd(), ".github", "workflows", "release-macos.yml"), "utf8");
  const job = release.slice(release.indexOf("\n  require-green-ci:\n"), release.indexOf("\n  find-release-files:\n"));
  assert.match(job, /node scripts\/desktop-release\/check-release-full-checks\.mjs --repo="\$GITHUB_REPOSITORY" --sha="\$RELEASE_SHA" --tree="\$RELEASE_TREE" --tag="\$RELEASE_TAG"/);
  assert.match(job, /sparse-checkout: \|\n\s+scripts\/desktop\n\s+scripts\/desktop-release\n/);
});
