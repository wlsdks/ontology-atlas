import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { MAIN_EVENT } from "../../../scripts/ci/plan-base.mjs";

/**
 * One workflow starts every check of main, at most once an hour and only for a commit without a run
 * (`main-checks.yml`). Its script runs here against a `gh` that answers from a file and lists a new run
 * for each event it is sent, with the workflow's own `--jq` filters.
 */
const read = (name: string) => readFileSync(path.join(process.cwd(), ".github/workflows", name), "utf8");
type Workflow = {
  on: Record<string, { types?: string[]; cron?: string }[] | { types?: string[] } | null>;
  permissions: object;
  concurrency: { group: string; "cancel-in-progress": boolean };
  jobs: Record<string, { if: string; permissions: object; steps: { uses?: string; env: Record<string, string>; run: string }[] }>;
};
const source = read("main-checks.yml");
const workflow = parse(source) as Workflow;
const STARTED = ["checks.yml", "windows-beta-check.yml", "deploy-pages.yml", "dependency-audit.yml", "acp-registry.yml"];

const HEAD = "a".repeat(40);
const OLDER = "b".repeat(40);
type Run = { id: number; head_sha: string; conclusion: string | null; minutesAgo: number };

/** How many times the script starts main's checks, called once for each of `asked` over the same runs. */
function starts(runs: Run[], asked: { event: string; now?: boolean }[], { lists = true, answers = true } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "main-checks-"));
  try {
    const listed = path.join(dir, "runs.json");
    const events = path.join(dir, "events");
    const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString().replace(/\.\d+Z$/, "Z");
    writeFileSync(listed, JSON.stringify({ workflow_runs: runs.map(({ minutesAgo, ...run }) => ({ ...run, created_at: at(minutesAgo) })) }));
    writeFileSync(events, "");
    const gh = path.join(dir, "gh");
    writeFileSync(gh, `#!/bin/bash
set -e
${answers ? "" : "echo 'HTTP 502' >&2; exit 1"}
filter="\${@: -1}"
case "$2" in
  */dispatches)
    echo "$4" >> "${events}"
    ${lists ? `jq '.workflow_runs |= [{id: 99, head_sha: "${HEAD}", conclusion: null, created_at: (now | todate)}] + .' "${listed}" > "${listed}.new"; mv "${listed}.new" "${listed}"` : ""} ;;
  */commits/main) echo "${HEAD}" ;;
  */checks.yml/runs?event=${MAIN_EVENT}*) jq -r "$filter" "${listed}" ;;
  *) echo "unexpected: $*" >&2; exit 1 ;;
esac
`);
    chmodSync(gh, 0o755);
    const [step] = workflow.jobs.start.steps;
    let status = 0;
    let said = "";
    for (const { event, now } of asked) {
      const result = spawnSync("bash", ["-e", "-c", `sleep() { :; }\n${step.run}`], {
        encoding: "utf8",
        env: { PATH: `${dir}:/usr/bin:/bin`, GITHUB_REPOSITORY: "o/r", EVENT_NAME: event, NOW: now === undefined ? "" : String(now) },
      });
      status ||= result.status ?? 1;
      said += result.stdout + result.stderr;
    }
    return { started: readFileSync(events, "utf8").split("\n").filter(Boolean), status, said };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const count = (runs: Run[], ...asked: { event: string; now?: boolean }[]) => {
  const { started, status, said } = starts(runs, asked);
  expect(status, said).toBe(0);
  return started.length;
};
const schedule = { event: "schedule" };
const landing = { event: "workflow_dispatch", now: false };
const now = { event: "workflow_dispatch", now: true };
const run = (head_sha: string, minutesAgo: number, conclusion: string | null = "success", id = 1): Run => ({ id, head_sha, conclusion, minutesAgo });

describe("the one start of main's checks", () => {
  it("starts nothing for a commit that has a run, green, red or going, however long ago", () => {
    for (const conclusion of ["success", "failure", null]) {
      expect(count([run(HEAD, 300, conclusion)], schedule, landing), String(conclusion)).toBe(0);
    }
  });

  it("starts once for a head without a run, and again when its run was cancelled", () => {
    expect(starts([run(OLDER, 61)], [schedule]).started).toEqual(["event_type=check-main"]);
    expect(count([run(OLDER, 61)], landing)).toBe(1);
    expect(count([], schedule)).toBe(1);
    expect(count([run(HEAD, 90, "cancelled", 2), run(OLDER, 95)], schedule)).toBe(1);
  });

  it("lets a landing start nothing within the hour, and the schedule reach the merge it left", () => {
    expect(count([run(OLDER, 30)], landing)).toBe(0);
    expect(count([run(OLDER, 30)], schedule)).toBe(1);
  });

  it("starts one run for two landings at once, which wait for each other in one group", () => {
    expect(count([run(OLDER, 61)], landing, landing)).toBe(1);
    expect(workflow.concurrency["cancel-in-progress"]).toBe(false);
    expect(workflow.concurrency.group).toBe("check-main-${{ inputs.now && 'now' || 'due' }}");
  });

  it("starts at once when asked for now, also within the hour and for a commit that has a run", () => {
    expect(count([run(OLDER, 1)], now)).toBe(1);
    expect(count([run(HEAD, 1, "failure")], now)).toBe(1);
  });

  it("starts one run for all the landings a red main holds, which each ask for it now", () => {
    expect(count([run(OLDER, 5, "failure")], now, now, now)).toBe(1);
    expect(count([run(HEAD, 1, null)], now)).toBe(0);
  });

  it("fails when GitHub does not answer, and warns when it lists no run for the event", () => {
    const unread = starts([run(OLDER, 61)], [schedule], { answers: false });
    expect([unread.status, unread.started]).toEqual([1, []]);
    const unlisted = starts([run(OLDER, 61)], [schedule], { lists: false });
    expect([unlisted.status, unlisted.started.length]).toEqual([0, 1]);
    expect(unlisted.said).toMatch(/::warning::GitHub took the event and listed no Checks run/);
  });

  it("is the one way a merge reaches the workflows that check main", () => {
    for (const name of STARTED) {
      const { on } = parse(read(name)) as Workflow;
      expect(on[MAIN_EVENT], name).toEqual({ types: ["check-main"] });
      expect(Object.keys(on), `${name} starts again for each merge`).not.toContain("push");
    }
    const [{ cron }] = workflow.on.schedule as { cron: string }[];
    const minute = Number(/^(\d+) \* \* \* \*$/.exec(cron)?.[1]);
    expect(Math.min(minute, 60 - minute), "GitHub drops starts near the full hour").toBeGreaterThan(5);
  });

  it("holds its write token on main alone, in a job that runs no action and checks nothing out", () => {
    expect(Object.keys(workflow.on)).toEqual(["schedule", "workflow_dispatch"]);
    expect(workflow.permissions).toEqual({});
    expect(Object.keys(workflow.jobs)).toEqual(["start"]);
    const { start } = workflow.jobs;
    expect(start.if).toBe("github.ref == 'refs/heads/main'");
    expect(start.permissions).toEqual({ actions: "read", contents: "write" });
    expect(start.steps).toHaveLength(1);
    expect(start.steps[0].uses).toBeUndefined();
    expect(start.steps[0].env).toEqual({ GH_TOKEN: "${{ github.token }}", EVENT_NAME: "${{ github.event_name }}", NOW: "${{ inputs.now }}" });
    expect(start.steps[0].run.match(/\bgh \w+/g), "a call other than the two reads and the one event").toEqual(["gh api", "gh api", "gh api"]);
  });
});
