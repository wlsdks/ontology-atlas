import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";

import { describe, expect, it } from "vitest";

/**
 * Every CI job has a `timeout-minutes` (GitHub's default is six hours), and every status context
 * `main` requires is still produced by a job. Only the workflow files are read; no run is compared,
 * so a slow runner cannot turn this red.
 */

const WORKFLOWS = path.join(process.cwd(), ".github/workflows");

/** Jobs that delegate to a reusable workflow; the callee owns the timeout. */
const DELEGATING_JOBS = new Set(["release-macos.yml:build-release-files", "release-macos.yml:list-mcp-registry", "promote-release.yml:list-mcp-registry"]);

type Job = {
  file: string;
  key: string;
  timeout: number | null;
  delegates: boolean;
};

/**
 * A two-space-indented key under `jobs:` starts a job; the block runs to the next one.
 * Parsed as text on purpose — this repository has no YAML parser in its dependency
 * tree, and adding one to read seven files would be the larger change.
 */
function jobs(): Job[] {
  const found: Job[] = [];
  for (const file of readdirSync(WORKFLOWS).filter((name) => name.endsWith(".yml"))) {
    const lines = readFileSync(path.join(WORKFLOWS, file), "utf8").split("\n");
    const start = lines.findIndex((line) => line === "jobs:");
    expect(start, `${file} has no jobs: block`).toBeGreaterThan(-1);
    let current: Job | null = null;
    for (const line of lines.slice(start + 1)) {
      const key = /^ {2}([A-Za-z][\w-]*):\s*$/.exec(line)?.[1];
      if (key) {
        current = { file, key, timeout: null, delegates: false };
        found.push(current);
        continue;
      }
      if (!current) continue;
      const timeout = /^\s*timeout-minutes: (\d+)\s*$/.exec(line)?.[1];
      if (timeout) current.timeout = Number(timeout);
      if (/^\s{4}uses:\s*\.\/\.github\/workflows\//.test(line)) current.delegates = true;
    }
  }
  return found;
}

describe("CI job ceilings and required contexts", () => {
  const all = jobs();
  const owned = all.filter((job) => !job.delegates && !DELEGATING_JOBS.has(`${job.file}:${job.key}`));

  it("finds every workflow job — a parser that finds none would pass everything", () => {
    expect(all.length, "no jobs parsed out of .github/workflows").toBeGreaterThan(15);
    expect(new Set(all.map((job) => job.file)).size, "not every workflow was read").toBeGreaterThan(5);
    expect(owned.length).toBeGreaterThan(14);
  });

  it("gives every job a timeout — GitHub's default is six hours", () => {
    const missing = owned.filter((job) => job.timeout === null).map((job) => `${job.file}:${job.key}`);
    expect(missing, `these jobs have no timeout-minutes:\n${missing.join("\n")}`).toEqual([]);
  });

  /**
   * `main` requires these contexts by exact name; a renamed job would leave a pull request waiting for
   * a check that no longer exists. The names are pinned here, not read from the API, because a test
   * must not need the network. Changing branch protection changes this list in the same pull request.
   */
  const REQUIRED_CONTEXTS = ["Required checks"];

  it("still produces every status context main requires, by exact name", () => {
    const names = readdirSync(WORKFLOWS)
      .filter((name) => name.endsWith(".yml"))
      .flatMap((file) =>
        readFileSync(path.join(WORKFLOWS, file), "utf8")
          .split("\n")
          .map((line) => /^ {4}name: (.+)$/.exec(line)?.[1]?.trim())
          .filter((name): name is string => Boolean(name)),
      );
    expect(names.length, "no job names parsed — this test would be idling").toBeGreaterThan(15);

    const produced = new Set(names);

    const missing = REQUIRED_CONTEXTS.filter((context) => !produced.has(context));
    expect(
      missing,
      `main requires these contexts and no job produces them any more:\n${missing.join("\n")}\n` +
        "Renaming a required job blocks every merge until branch protection is edited; change both together.",
    ).toEqual([]);
  });

  /**
   * A matrix job skipped by its own `if` reports one check with the expression still in the name. That
   * phantom is tolerated: the draft guard must stay in every job header, and static jobs would
   * triplicate the YAML. `scripts/landing/pr-land.test.mjs` holds the enforcement.
   */
  it("keeps the draft guard in every matrix job header, as the draft-cost decision requires", () => {
    const guard = "github.event.pull_request.draft == false";
    for (const file of ["checks.yml"]) {
      const text = readFileSync(path.join(WORKFLOWS, file), "utf8");
      const matrixJobs = text.split(/^ {2}(?=[A-Za-z][\w-]*:\s*$)/m).filter((block) => /^ {4}strategy:/m.test(block));
      expect(matrixJobs.length, `${file}: no matrix job found — this test would be idling`).toBeGreaterThan(0);
      for (const block of matrixJobs) {
        const name = /^([A-Za-z][\w-]*):/.exec(block)?.[1] ?? "?";
        expect(block, `${file}:${name} would run on a draft`).toContain(guard);
      }
    }
  });

  it("cancels superseded runs per ref so a new push does not queue behind the old one", () => {
    for (const file of readdirSync(WORKFLOWS).filter((name) => name.endsWith(".yml"))) {
      const text = readFileSync(path.join(WORKFLOWS, file), "utf8");
      if (!/^on:/m.test(text)) continue;
      // A release is the exception and says so in its own file: cancelling a
      // half-published release is worse than paying for a duplicate run.
      if (file === "release-macos.yml") {
        expect(text, "the release must not cancel in progress").toContain("cancel-in-progress: false");
        continue;
      }
      // The browser suite gates stable releases on the run of their exact commit, so a run on a tag
      // must finish; it runs on no pull request or push, so there is nothing to supersede.
      if (file === "e2e.yml") {
        expect(text, "the browser suite must not cancel in progress").toContain("cancel-in-progress: false");
        continue;
      }
      if (!/pull_request|push:|repository_dispatch:/.test(text)) continue;
      // Its scheduled run is main's only Windows and macOS verdict, so the next must not cancel a slow one.
      if (file === "windows-beta-check.yml") {
        expect(text, `${file} must cancel everything but its scheduled run`).toContain(
          "cancel-in-progress: ${{ github.event_name != 'schedule' }}",
        );
        continue;
      }
      // `pnpm pr:land` and releases read the runs of main's hourly checks, so each must finish; pull
      // requests still cancel their superseded runs.
      if (file === "checks.yml") {
        expect(text, `${file} must cancel everything but a run of main's checks`).toContain(
          "cancel-in-progress: ${{ github.event_name != 'repository_dispatch' }}",
        );
        // Those runs share one group, in which GitHub keeps one waiting run, the newest: its plan reaches
        // back to the last green commit, so it covers the merges whose waiting runs it replaced.
        const group = /^  group: (.*)$/m.exec(text)?.[1] ?? "";
        const groupOf = (event: string, attempt: string, run: string) => String(vm.runInNewContext(
          `[${[...group.matchAll(/\$\{\{(.*?)\}\}/g)].map(([, expression]) => expression).join(",")}].join()`,
          { github: { event_name: event, run_attempt: attempt, run_id: run, ref: "refs/heads/main", workflow: "w" } },
        ));
        expect(groupOf("repository_dispatch", "1", "7"), `${file}: runs of main share a group of their own`).toBe(groupOf("repository_dispatch", "1", "8"));
        expect(groupOf("repository_dispatch", "1", "7")).not.toBe(groupOf("workflow_dispatch", "1", "7"));
        // A rerun of an older one in the shared group would replace the newest one that waits.
        expect(groupOf("repository_dispatch", "2", "7"), `${file}: a rerun takes the place of a waiting run`).not.toBe(groupOf("repository_dispatch", "1", "8"));
        expect(group, `${file}: pull requests keep the shared per-ref group`).toMatch(/\|\| 'change' \}\}$/);
        continue;
      }
      expect(text, `${file} has no concurrency group`).toMatch(/^concurrency:/m);
      expect(text, `${file} does not cancel a superseded run`).toContain("cancel-in-progress: true");
    }
  });
});
