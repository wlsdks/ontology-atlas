import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";


/**
 * Only main saves a Rust cache (`Swatinem/rust-cache`), so a job that main's own run can skip, by its
 * plan or a reused verdict, must still refresh its exact key there, or pull requests build from an
 * ever older partial match. On 2026-12-12 the test and lint jobs' newest entries were a day and two
 * lockfile changes old. Read as text: the repository has no YAML parser (`workflow-budgets`).
 */

const WORKFLOWS = path.join(process.cwd(), ".github/workflows");
const RUST_CACHE = "Swatinem/rust-cache@";
/** `rust-cache` hashes every variable with these prefixes into its key. */
const KEY_ENV_PREFIXES = ["CARGO", "CC", "CFLAGS", "CXX", "CMAKE", "RUST"];

type Step = { name: string; id: string; if: string; uses: string; run: string; with: Map<string, string> };
type Job = { workflow: string; key: string; if: string; env: Map<string, string>; steps: Step[] };

function parseJobs(workflow: string, source: string): Job[] {
  const lines = source.split("\n");
  const jobs: Job[] = [];
  let job: Job | null = null;
  let step: Step | null = null;
  let block: "env" | "steps" | "with" | "run" | null = null;
  for (const line of lines.slice(lines.indexOf("jobs:") + 1)) {
    if (/^\s*#/.test(line) || line.trim() === "") continue;
    const jobKey = /^ {2}([A-Za-z][\w-]*):\s*$/.exec(line)?.[1];
    if (jobKey) {
      job = { workflow, key: jobKey, if: "", env: new Map(), steps: [] };
      jobs.push(job);
      step = null;
      block = null;
      continue;
    }
    if (!job) continue;
    const jobField = /^ {4}([\w-]+):\s*(.*)$/.exec(line);
    if (jobField) {
      const [, field, value] = jobField;
      if (field === "if") job.if = value;
      block = field === "env" ? "env" : field === "steps" ? "steps" : null;
      continue;
    }
    if (block === "env") {
      const entry = /^ {6}([\w-]+):\s*(.*)$/.exec(line);
      if (entry) job.env.set(entry[1], entry[2]);
      continue;
    }
    const start = /^ {6}- name: (.*)$/.exec(line)?.[1];
    if (start !== undefined) {
      step = { name: start, id: "", if: "", uses: "", run: "", with: new Map() };
      job.steps.push(step);
      block = "steps";
      continue;
    }
    if (!step) continue;
    const stepField = /^ {8}([\w-]+):\s*(.*)$/.exec(line);
    if (stepField) {
      const [, field, value] = stepField;
      if (field === "id") step.id = value;
      if (field === "if") step.if = value;
      if (field === "uses") step.uses = value;
      if (field === "run") step.run = value;
      block = field === "with" ? "with" : field === "run" ? "run" : "steps";
      continue;
    }
    if (block === "with") {
      const entry = /^ {10}([\w-]+):\s*(.*)$/.exec(line);
      if (entry) step.with.set(entry[1], entry[2]);
    } else if (block === "run") {
      step.run += `\n${line.trim()}`;
    }
  }
  return jobs;
}

const workflows = readdirSync(WORKFLOWS)
  .filter((name) => name.endsWith(".yml"))
  .map((name) => ({ name, source: readFileSync(path.join(WORKFLOWS, name), "utf8") }));
const jobs = workflows.flatMap(({ name, source }) => parseJobs(name, source));
const isLookup = (step: Step) => step.with.get("lookup-only") === "true";
const cacheSteps = jobs.flatMap((job) =>
  job.steps.filter((step) => step.uses.startsWith(RUST_CACHE) && !isLookup(step)).map((step) => ({ job, step })),
);

/** What decides the key: every input but whether it saves or only looks. */
function keyInputs(step: Step): string {
  return [...step.with].filter(([name]) => name !== "save-if" && name !== "lookup-only").sort().map(([name, value]) => `${name}=${value}`).join("\n");
}

/** The lookup step that lets this cache step run on a run of main that skips the job's own work, if any. */
function refreshPath(job: Job, cache: Step): string | null {
  const index = job.steps.indexOf(cache);
  const lookup = job.steps.slice(0, index).find((step) => step.uses.startsWith(RUST_CACHE) && isLookup(step));
  if (!lookup) return `${job.workflow}:${job.key} has no lookup-only rust-cache step before "${cache.name}"`;
  if (lookup.with.get("save-if") !== "false") return `${job.workflow}:${job.key}: the lookup must never save`;
  if (keyInputs(lookup) !== keyInputs(cache)) return `${job.workflow}:${job.key}: the lookup computes another key than "${cache.name}"`;
  const missed = `steps.${lookup.id}.outputs.cache-hit`;
  if (!lookup.id || (cache.if && !cache.if.includes(missed))) {
    return `${job.workflow}:${job.key}: "${cache.name}" does not run when the lookup misses`;
  }
  const builds = job.steps.slice(index + 1).filter((step) => step.run && step.if.includes(missed));
  if (builds.length === 0) return `${job.workflow}:${job.key}: nothing builds when the lookup misses`;
  if (/needs\.[\w-]+\.outputs/.test(job.if) && !job.if.endsWith("|| github.event_name == 'repository_dispatch' }}")) {
    return `${job.workflow}:${job.key}: the plan can skip the job on main, and with it the lookup`;
  }
  return null;
}

describe("main's Rust caches", () => {
  it("finds every rust-cache step, so an empty scan cannot pass", () => {
    expect(cacheSteps.length).toBeGreaterThanOrEqual(9);
    expect(new Set(cacheSteps.map(({ job }) => job.workflow))).toEqual(new Set(["checks.yml", "windows-beta-check.yml"]));
  });

  it("saves a Rust cache only from main", () => {
    for (const { job, step } of cacheSteps) {
      const saveIf = step.with.get("save-if") ?? "";
      const decided = saveIf === "${{ env.SAVE == 'true' }}" ? job.env.get("SAVE") ?? "" : saveIf;
      expect(decided, `${job.workflow}:${job.key} saves outside main`).toContain("github.ref == 'refs/heads/main'");
    }
  });

  it("keeps a job-level variable out of every Rust cache key, so a refresh computes a pull request's key", () => {
    for (const { job } of cacheSteps) {
      for (const name of job.env.keys()) {
        expect(KEY_ENV_PREFIXES.some((prefix) => name.startsWith(prefix)), `${job.workflow}:${job.key} sets ${name} on the job`).toBe(false);
      }
    }
  });

  it("refreshes every Rust cache a run of main can skip, in the job or in one that always runs", () => {
    for (const { job, step } of cacheSteps) {
      const skippable = /needs\.[\w-]+\.outputs/.test(job.if) || step.if !== "";
      if (!skippable) continue;
      const own = refreshPath(job, step);
      if (own === null) continue;
      // A scheduled run on main starts every job of its workflow, whatever the hourly runs between planned.
      if (/^ {2}schedule:\n {4}- cron: /m.test(workflows.find(({ name }) => name === job.workflow)!.source)) continue;
      // A shared key may be refreshed by another job of the workflow that every hourly run starts.
      const shared = step.with.get("shared-key");
      const sibling = cacheSteps.find(
        (other) =>
          other.job !== job
          && other.job.workflow === job.workflow
          && shared !== undefined
          && other.step.with.get("shared-key") === shared
          && keyInputs(other.step) === keyInputs(step)
          && !/needs\.[\w-]+\.outputs/.test(other.job.if)
          && refreshPath(other.job, other.step) === null,
      );
      expect(sibling, own).toBeDefined();
    }
  });

  it("never cancels a run of main that has begun, so the next one cannot cancel a save", () => {
    for (const name of new Set(cacheSteps.map(({ job }) => job.workflow))) {
      const source = workflows.find((workflow) => workflow.name === name)!.source;
      if (!/^ {2}repository_dispatch:/m.test(source)) continue;
      // One group for every such run drops only a waiting run, which saved nothing yet.
      if (source.includes("\n  cancel-in-progress: ${{ github.event_name != 'repository_dispatch' }}\n")) continue;
      const group = /^ {2}group: (.*)$/m.exec(source)?.[1] ?? "";
      expect(group, `${name}: runs of main share a group`).toContain("github.event_name == 'repository_dispatch' && format('main-{0}', github.run_id)");
    }
  });
});
