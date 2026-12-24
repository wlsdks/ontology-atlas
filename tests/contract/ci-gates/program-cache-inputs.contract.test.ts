import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { rustFlags } from "../../../scripts/lib/packaging/rust-flags.mjs";

/**
 * One job per run builds each Rust program the lanes start (`checks.yml`). It takes the program main
 * keeps, else the one an earlier run of the same pull request built, and builds only when neither
 * is of these sources. What a pull request keeps must never reach main or a release, and no lane may
 * be handed a program of other sources. The steps' own conditions are evaluated here, case by case.
 */

type Env = Record<string, string | boolean>;
type Step = { name?: string; id?: string; if?: string; uses?: string; run?: string; env?: Env; with?: Record<string, string | boolean> };
type Job = { env?: Env; steps?: Step[] };
type Workflow = { on: unknown; env?: Env; jobs: Record<string, Job> };

const WORKFLOWS = path.join(process.cwd(), ".github/workflows");
const workflows = new Map<string, Workflow>(
  readdirSync(WORKFLOWS).filter((name) => name.endsWith(".yml")).map((name) => [name, parse(readFileSync(path.join(WORKFLOWS, name), "utf8")) as Workflow]),
);
const checks = workflows.get("checks.yml")!;

const PROGRAMS = [
  { job: "mcp-program", program: "mcp-server", plan: "mcp_program", restored: "mcp-program", key: "mcp-program-${{ runner.os }}-${{ runner.arch }}-lto-false-cgu-16-", what: "MCP program" },
  { job: "layout-program", program: "site-data", plan: "layout_program", restored: "program", key: "site-data-${{ runner.os }}-${{ runner.arch }}-", what: "layout program" },
] as const;

type Case = { event: "pull_request" | "push" | "workflow_dispatch"; ref?: string; used: boolean; main: boolean; own?: boolean };

/** The value of a workflow expression, whose operators JavaScript shares; a name nothing set is empty. */
function evaluated(expression: string, names: Record<string, unknown>): unknown {
  const text = expression.replace(/^\$\{\{\s*|\s*\}\}$/g, "").replace(/\b(?:env|needs|github|steps)(?:\.[\w-]+)+/g, (name) => `value(${JSON.stringify(name)})`);
  return vm.runInNewContext(text, { value: (name: string) => names[name] ?? "" });
}

/** The names of the steps that run in one case, each cache restore answering as the case says. */
function stepsRun({ job, plan, restored }: (typeof PROGRAMS)[number], { event, ref, used, main, own = false }: Case): string[] {
  const names: Record<string, unknown> = {
    "github.event_name": event,
    "github.ref": ref ?? (event === "pull_request" ? "refs/pull/1/merge" : "refs/heads/main"),
    [`needs.plan.outputs.${plan}`]: String(used),
    "needs.plan.result": "success",
  };
  for (const [name, value] of Object.entries(checks.jobs[job].env ?? {})) names[`env.${name}`] = String(evaluated(String(value), names));
  const ran: string[] = [];
  for (const step of checks.jobs[job].steps ?? []) {
    if (step.if !== undefined && !evaluated(step.if, names)) continue;
    ran.push(step.name ?? "");
    if (step.id === restored) names[`steps.${restored}.outputs.cache-hit`] = String(main);
    if (step.id === "own-program") names["steps.own-program.outputs.cache-hit"] = String(own);
    // main always holds the Rust cache's exact key here; its refresh has a contract of its own.
    if (step.id === "rust-cache-lookup") names["steps.rust-cache-lookup.outputs.cache-hit"] = "true";
  }
  return ran;
}

const step = (job: string, name: string) => checks.jobs[job].steps?.find((each) => each.name === name);
const paths = (each: Step | undefined) => String(each?.with?.path ?? "").trim().split("\n").map((line) => line.trim());

describe.each(PROGRAMS)("the $what of one run", (program) => {
  const { job, what } = program;
  const build = `Build the ${what}`;
  const keep = `Keep the ${what} for this pull request's later runs`;
  const save = `Save the built ${what}`;
  const refuse = `Refuse ${what.startsWith("MCP") ? "an" : "a"} ${what} of other sources`;
  const hand = `Hand the ${what} to the lanes`;

  it("is neither built nor kept by a pull request that changes nothing it is built from", () => {
    const ran = stepsRun(program, { event: "pull_request", used: true, main: true });
    expect(ran.slice(-2)).toEqual([refuse, hand]);
    expect(ran.filter((name) => /Build|Install|Cache|Keep|Save|built before/.test(name))).toEqual([]);
  });

  it("is built once by a pull request that changes it, and taken by the later runs of that pull request", () => {
    const first = stepsRun(program, { event: "pull_request", used: true, main: false });
    expect(first.slice(first.indexOf(build))).toEqual([build, refuse, hand, keep]);
    const later = stepsRun(program, { event: "pull_request", used: true, main: false, own: true });
    expect(later.slice(-3)).toEqual([`Restore the ${what} this pull request built before`, refuse, hand]);
    expect(later).not.toContain(build);
  });

  it("is saved for everyone by a push to main alone, which never asks for what a pull request kept", () => {
    for (const used of [true, false]) {
      const ran = stepsRun(program, { event: "push", used, main: false });
      expect(ran).toEqual(expect.arrayContaining([build, save]));
      expect(ran.filter((name) => /pull request/.test(name))).toEqual([]);
      expect(stepsRun(program, { event: "push", used, main: true })).not.toContain(build);
    }
    for (const event of ["pull_request", "workflow_dispatch"] as const) {
      for (const used of [true, false]) expect(stepsRun(program, { event, used, main: false }), event).not.toContain(save);
    }
    expect(stepsRun(program, { event: "workflow_dispatch", used: true, main: false }).filter((name) => /pull request/.test(name))).toEqual([]);
  });

  it("is keyed on the digest of its inputs, under one name for main and another for a pull request", () => {
    expect(step(job, `Restore the built ${what}`)?.with?.key).toBe(`${program.key}\${{ steps.inputs.outputs.digest }}`);
    expect(step(job, `Restore the ${what} this pull request built before`)?.with?.key).toBe(`pull-request-${program.key}\${{ steps.inputs.outputs.digest }}`);
    expect(step(job, save)?.with?.key).toBe(`\${{ steps.${program.restored}.outputs.cache-primary-key }}`);
    expect(step(job, keep)?.with?.key).toBe("${{ steps.own-program.outputs.cache-primary-key }}");
  });

  it("is restored and saved with the record of its inputs, and refused by it", () => {
    expect(step(job, refuse)?.run).toBe(`node scripts/ci/program-inputs.mjs check --program=${program.program}`);
    const handed = paths(step(job, hand));
    for (const name of [`Restore the built ${what}`, `Restore the ${what} this pull request built before`, save, keep]) {
      expect(paths(step(job, name)), `${name}: GitHub finds an entry only by the paths it was saved with`).toEqual([handed[0], `${handed[0]}.inputs`]);
    }
  });
});

describe("every workflow that takes a cached program", () => {
  const cacheSteps = [...workflows].flatMap(([workflow, { jobs }]) =>
    Object.entries(jobs).flatMap(([job, { steps = [] }]) =>
      steps.filter((each) => each.uses?.startsWith("actions/cache")).map((each) => ({ where: `${workflow}:${job}: ${each.name}`, workflow, job, each }))),
  );
  const named = cacheSteps.filter(({ each }) => /\b(?:site-data|mcp-program)-/.test(String(each.with?.key)));

  it("finds the steps, so an empty scan cannot pass", () => {
    expect(new Set(named.map(({ workflow }) => workflow))).toEqual(new Set(["checks.yml", "e2e.yml", "vault-freshness.yml"]));
  });

  it("takes only the exact key, never a near one", () => {
    for (const { where, each } of named) expect(each.with?.["restore-keys"], where).toBeUndefined();
  });

  // A digest inside `echo` fails unseen and leaves an empty key, one name for every program.
  it("names the digest where a failure ends the job, records a build and refuses a program of other sources", () => {
    for (const job of new Set(named.map(({ workflow, job: key }) => `${workflow} ${key}`))) {
      const [workflow, key] = job.split(" ");
      const steps = workflows.get(workflow)!.jobs[key].steps ?? [];
      const program = key === "mcp-program" ? "mcp-server" : "site-data";
      const at = (text: string) => steps.findIndex((each) => each.run?.includes(text));
      const digest = steps.find((each) => each.id === "inputs");
      expect(digest?.run?.split("\n").slice(0, 2), job).toEqual([`digest="$(node scripts/ci/program-inputs.mjs digest --program=${program})"`, 'echo "digest=$digest" >> "$GITHUB_OUTPUT"']);
      const build = steps[at(program === "site-data" ? "build-site-data.mjs" : "build-mcp-binary.mjs")];
      expect(build?.run?.trim().split("\n").at(-1), job).toBe(`node scripts/ci/program-inputs.mjs record --program=${program}`);
      const taken = steps.findIndex((each) => each.uses?.startsWith("actions/upload-artifact") || each.run?.includes("validate-vault.mjs"));
      const checked = at(`program-inputs.mjs check --program=${program}`);
      expect(checked, job).toBeGreaterThan(steps.indexOf(build));
      expect(checked, job).toBeLessThan(taken);
    }
  });

  // The digest takes these flags in: a step that sees others names or expects another program.
  it("names, records and checks a program under the same Rust flags, which the Rust cache does not see", () => {
    const flagsOf = (...envs: (Env | undefined)[]) => rustFlags(Object.assign({}, ...envs) as Record<string, string>);
    for (const job of new Set(named.map(({ workflow, job: key }) => `${workflow} ${key}`))) {
      const [workflow, key] = job.split(" ");
      const { env, jobs } = workflows.get(workflow)!;
      const steps = (jobs[key].steps ?? []).filter((each) => each.run?.includes("program-inputs.mjs"));
      expect(steps.length, job).toBe(3);
      for (const each of steps) expect(flagsOf(env, jobs[key].env, each.env), `${job}: ${each.name}`).toEqual(flagsOf(env, jobs[key].env, steps[0].env));
      expect(flagsOf(env, jobs[key].env), `${job}: a job's flags rename the Rust cache other jobs restore`).toEqual([]);
    }
    const build = step("mcp-program", "Build the MCP program");
    expect(flagsOf(build?.env)).toEqual([["CARGO_PROFILE_RELEASE_CODEGEN_UNITS", "16"], ["CARGO_PROFILE_RELEASE_LTO", "false"]]);
  });

  it("asks for what a pull request kept only where a pull request runs", () => {
    const own = cacheSteps.filter(({ each }) => String(each.with?.key).startsWith("pull-request-"));
    expect(own.map(({ workflow }) => workflow).sort()).toEqual(["checks.yml", "checks.yml", "vault-freshness.yml"]);
    // `vault-freshness.yml` runs its job for a pull request's event alone.
    const freshness = workflows.get("vault-freshness.yml")!.jobs.freshness as Job & { if: string };
    expect(freshness.if).toContain("github.event.pull_request != null");
  });

  it("asks for the layout program by the keys and paths the job that saves it uses", () => {
    const saved = ["Restore the built layout program", "Restore the layout program this pull request built before"].map((name) => step("layout-program", name));
    const taken = named.filter(({ workflow }) => workflow === "vault-freshness.yml").map(({ each }) => each);
    expect(taken.map((each) => [each.with?.key, paths(each)])).toEqual(saved.map((each) => [each?.with?.key, paths(each)]));
  });
});
