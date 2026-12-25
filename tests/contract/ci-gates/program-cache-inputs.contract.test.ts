import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { rustFlags } from "../../../scripts/lib/packaging/rust-flags.mjs";

/**
 * The plan job makes ready each Rust program the machines start (`checks.yml`). It takes the program
 * main keeps, else the one an earlier run of the same pull request built, and builds only when neither
 * is of these sources. What a pull request keeps must never reach main or a release, and no machine may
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
  { program: "mcp-server", id: "mcp-program", key: "mcp-program-${{ runner.os }}-${{ runner.arch }}-${{ steps.inputs.outputs.mcp }}", what: "MCP program", handed: ["src-tauri/binaries/ontology-atlas-mcp-x86_64-unknown-linux-gnu", "src-tauri/binaries/ontology-atlas-mcp-goldens"], records: ".inputs" },
  { program: "site-data-beside-mcp", id: "layout-program", key: "site-data-${{ runner.os }}-${{ runner.arch }}-${{ steps.inputs.outputs.layout }}", what: "layout program", handed: ["src-tauri/target/debug/site-data"], records: ".inputs" },
  // One folder, which holds the records beside the programs.
  { program: "source-rules", id: "rule-tests", key: "source-rules-${{ runner.os }}-${{ runner.arch }}-${{ steps.inputs.outputs.rules }}", what: "rule tests", handed: ["src-tauri/binaries/source-rules"], records: null },
] as const;
type Program = (typeof PROGRAMS)[number]["id"];

/** `held`: which programs a cache answers with; `rust`: whether main holds the Rust cache's exact key. */
type Case = { event: "pull_request" | "repository_dispatch" | "workflow_dispatch"; used?: boolean; main?: Program[]; own?: Program[]; rust?: boolean };

const plan = checks.jobs.plan;
const BUILD = "Build the missing programs";
/** The variable that asks the build step for each program. */
const ASKED: Record<Program, string> = { "mcp-program": "MCP", "layout-program": "LAYOUT", "rule-tests": "RULES" };
const HAND = ["Refuse a program of other sources", "Hand the programs to the machines"];

/** The value of a workflow expression, whose operators JavaScript shares; a name nothing set is empty. */
function evaluated(expression: string, names: Record<string, unknown>): unknown {
  const text = expression.replace(/^\$\{\{\s*|\s*\}\}$/g, "").replace(/\b(?:env|needs|github|steps)(?:\.[\w-]+)+/g, (name) => `value(${JSON.stringify(name)})`);
  return vm.runInNewContext(text, { value: (name: string) => names[name] ?? "" });
}

/** The steps that run in one case, and which programs the build step builds. */
function planned({ event, used = true, main = [], own = [], rust = true }: Case) {
  const names: Record<string, unknown> = {
    "github.event_name": event,
    "github.ref": event === "pull_request" ? "refs/pull/1/merge" : "refs/heads/main",
    "steps.impact.outputs.machines": used ? '[{"part":"1/1","rust":false}]' : "[]",
  };
  for (const [name, value] of Object.entries(plan.env ?? {})) names[`env.${name}`] = String(evaluated(String(value), names));
  const ran: string[] = [];
  let built: Program[] = [];
  for (const each of plan.steps ?? []) {
    if (each.if !== undefined && !evaluated(each.if, names)) continue;
    ran.push(each.name ?? "");
    for (const { id } of PROGRAMS) {
      if (each.id === id) names[`steps.${id}.outputs.cache-hit`] = String(main.includes(id));
      if (each.id === `own-${id}`) names[`steps.own-${id}.outputs.cache-hit`] = String(own.includes(id));
    }
    // The layout program is asked for before the Rust cache and restored after it, by the same keys.
    if (each.id === "layout-lookup") names["steps.layout-lookup.outputs.cache-hit"] = String(main.includes("layout-program"));
    if (each.id === "own-layout-lookup") names["steps.own-layout-lookup.outputs.cache-hit"] = String(own.includes("layout-program"));
    if (each.id === "rust-cache" || each.id === "build") names[`steps.${each.id}.outcome`] = "success";
    if (each.id === "compiled-crates") names["steps.compiled-crates.outputs.cache-matched-key"] = "compiled-crates-";
    if (each.id === "rust-cache-lookup") names["steps.rust-cache-lookup.outputs.cache-hit"] = String(rust);
    if (each.name === BUILD) {
      built = PROGRAMS.map(({ id }) => id).filter((id) => evaluated(String(each.env?.[ASKED[id]]), names));
    }
  }
  return { ran, built };
}

/** How the plan job compiles: with these set for one program alone, the programs' shared crates compile twice. */
const TEST_ONLY = [["CARGO_PROFILE_LOCAL_DEBUG", "false"], ["CARGO_PROFILE_LOCAL_INCREMENTAL", "false"], ["CARGO_PROFILE_LOCAL_OPT_LEVEL", "1"]];

const step = (job: string, name: string) => checks.jobs[job].steps?.find((each) => each.name === name);
const RUST_CACHE = "Cache Rust build";
const paths = (each: Step | undefined) => String(each?.with?.path ?? "").trim().split("\n").map((line) => line.trim());

describe.each(PROGRAMS)("the $what of one run", ({ id, what, key, handed, records }) => {
  const other = PROGRAMS.map((each) => each.id).filter((each) => each !== id);
  const keep = `Keep the ${what} for this pull request's later runs`;
  const save = `Save the built ${what}`;
  const ownRestore = `Restore the ${what} this pull request built before`;

  it("is neither built nor kept by a pull request that changes nothing it is built from", () => {
    const { ran } = planned({ event: "pull_request", main: PROGRAMS.map((each) => each.id) });
    expect(ran.slice(-2)).toEqual(HAND);
    expect(ran.filter((name) => /missing|Install|Cache|Keep|Save|built before/.test(name))).toEqual([]);
    expect(ran).not.toContain(RUST_CACHE);
  });

  it("is built once, alone, by a pull request that changes it, and taken by the later runs of that pull request", () => {
    const first = planned({ event: "pull_request", main: other });
    expect(first.built).toEqual([id]);
    expect(first.ran, "the outside libraries would be compiled again").toContain(RUST_CACHE);
    expect(first.ran.slice(first.ran.indexOf(BUILD))).toEqual([BUILD, ...HAND, keep]);
    const later = planned({ event: "pull_request", main: other, own: [id] });
    expect(later.ran).toContain(ownRestore);
    expect(later.ran.slice(-2)).toEqual(HAND);
    expect(later.built).toEqual([]);
    expect(later.ran).not.toContain(RUST_CACHE);
    expect(planned({ event: "pull_request" }).built).toEqual(PROGRAMS.map((each) => each.id));
  });

  it("is saved for everyone by main's own run alone, which never asks for what a pull request kept", () => {
    for (const used of [true, false]) {
      const { ran, built } = planned({ event: "repository_dispatch", used, main: other });
      expect(built, "main keeps our compiled crates, so it builds all that use them").toEqual(PROGRAMS.map((each) => each.id));
      expect(ran).toContain(save);
      expect(ran.filter((name) => /pull request/.test(name))).toEqual([]);
      expect(planned({ event: "repository_dispatch", used, main: PROGRAMS.map((each) => each.id) }).ran).not.toContain(BUILD);
    }
    for (const event of ["pull_request", "workflow_dispatch"] as const) expect(planned({ event }).ran, event).not.toContain(save);
    expect(planned({ event: "workflow_dispatch" }).ran.filter((name) => /pull request/.test(name))).toEqual([]);
  });

  it("is keyed on the digest of its inputs, under one name for main and another for a pull request", () => {
    expect(step("plan", `Restore the built ${what}`)?.with?.key).toBe(key);
    expect(step("plan", ownRestore)?.with?.key).toBe(`pull-request-${key}`);
    expect(step("plan", save)?.with?.key).toBe(`\${{ steps.${id}.outputs.cache-primary-key }}`);
    expect(step("plan", keep)?.with?.key).toBe(`\${{ steps.own-${id}.outputs.cache-primary-key }}`);
  });

  it("is restored and saved with the record of its inputs", () => {
    for (const name of [`Restore the built ${what}`, ownRestore, save, keep]) {
      expect(paths(step("plan", name)), `${name}: GitHub finds an entry only by the paths it was saved with`).toEqual(handed.flatMap((program) => (records ? [program, `${program}${records}`] : [program])));
    }
    expect(paths(step("plan", HAND[1]))).toEqual(expect.arrayContaining([...handed]));
  });
});

it("asks for the layout program by the names it is restored under", () => {
  for (const [ask, restore] of [["Look up the built layout program", "Restore the built layout program"], ["Look up the layout program this pull request built before", "Restore the layout program this pull request built before"]]) {
    const [asked, restored] = [step("plan", ask), step("plan", restore)];
    expect(asked?.with).toEqual({ path: restored?.with?.path, key: restored?.with?.key, "lookup-only": true });
  }
});

it("builds every program again for main's Rust cache, which holds the libraries of them all, and hands no machine a program when none is planned", () => {
  const all = PROGRAMS.map((each) => each.id);
  expect(planned({ event: "repository_dispatch", main: all, rust: false }).built).toEqual(all);
  expect(planned({ event: "repository_dispatch", main: ["mcp-program"], rust: false }).built).toEqual(all);
  expect(planned({ event: "repository_dispatch", used: false, main: all }).ran.filter((name) => HAND.includes(name))).toEqual([]);
});

describe("our crates as main compiled them", () => {
  const [RESTORE, DATE, SAVE] = ["Restore our crates as main compiled them", "Date the files that main compiled as old", "Save our compiled crates"];

  it("are kept by main alone, which compiles them from their sources, and started from by a pull request that builds", () => {
    const pull = planned({ event: "pull_request" }).ran;
    expect(pull.slice(pull.indexOf(RUST_CACHE), pull.indexOf(RUST_CACHE) + 3), "the Rust cache replaces the folder, and an undated file compiles its crate").toEqual([RUST_CACHE, RESTORE, DATE]);
    expect(pull.indexOf(BUILD)).toBeGreaterThan(pull.indexOf(DATE));
    expect(pull).not.toContain(SAVE);
    const main = planned({ event: "repository_dispatch" }).ran;
    expect(main).toContain(SAVE);
    expect(main).not.toContain(RESTORE);
    const full = planned({ event: "workflow_dispatch" }).ran;
    expect(full.filter((name) => [RESTORE, DATE, SAVE].includes(name)), "a release's own run compiles everything").toEqual([]);
    expect(planned({ event: "pull_request", main: PROGRAMS.map((each) => each.id) }).ran).not.toContain(RESTORE);
  });

  it("carry the commit they were compiled from, and only the plan job restores them", () => {
    expect(paths(step("plan", RESTORE))).toEqual(["${{ steps.inputs.outputs.crates }}", "src-tauri/target/local/compiled-from"]);
    expect(step("plan", SAVE)?.with).toEqual({ path: step("plan", RESTORE)?.with?.path, key: step("plan", RESTORE)?.with?.key });
    expect(step("plan", BUILD)?.run).toContain('if [ "$SAVE" = "true" ]; then git rev-parse HEAD > src-tauri/target/local/compiled-from; fi');
    const named = [...workflows].flatMap(([workflow, { jobs }]) => Object.values(jobs).flatMap(({ steps = [] }) => steps.filter((each) => String(each.with?.key).startsWith("compiled-crates-")).map((each) => `${workflow}: ${each.name}`)));
    expect(named).toEqual([`checks.yml: ${RESTORE}`, `checks.yml: ${SAVE}`]);
  });
});

describe("every workflow that takes a cached program", () => {
  const cacheSteps = [...workflows].flatMap(([workflow, { jobs }]) =>
    Object.entries(jobs).flatMap(([job, { steps = [] }]) =>
      steps.filter((each) => each.uses?.startsWith("actions/cache")).map((each) => ({ where: `${workflow}:${job}: ${each.name}`, workflow, job, each }))),
  );
  const named = cacheSteps.filter(({ each }) => /\b(?:site-data|mcp-program|source-rules)-/.test(String(each.with?.key)));

  it("finds the steps, so an empty scan cannot pass", () => {
    expect(new Set(named.map(({ workflow }) => workflow))).toEqual(new Set(["checks.yml", "e2e.yml"]));
  });

  it("takes only the exact key, never a near one", () => {
    for (const { where, each } of named) expect(each.with?.["restore-keys"], where).toBeUndefined();
  });

  /** Every `program-inputs.mjs` call of a job, with the Rust flags its own shell line, step and job give it. */
  function inputCalls(workflow: string, key: string) {
    const { env, jobs } = workflows.get(workflow)!;
    expect(rustFlags({ ...env, ...jobs[key].env } as Record<string, string>), `${workflow} ${key}: a job's flags rename the Rust cache other jobs restore`).toEqual([]);
    return (jobs[key].steps ?? []).flatMap((each, at) => {
      return (each.run ?? "").split("\n").flatMap((line) => {
        const flags = Object.fromEntries([...line.matchAll(/(CARGO_PROFILE_\w+)=(\w+)/g)].map(([, name, value]) => [name, value]));
        return [...line.matchAll(/program-inputs\.mjs (\w+) --program=([\w-]+)/g)].map(([, action, program]) => ({
          at, line, action, program, flags: rustFlags({ ...each.env, ...flags } as Record<string, string>).filter(([name]) => /^CARGO_/.test(name)),
        }));
      });
    });
  }

  // A digest inside `echo` fails unseen and leaves an empty key, one name for every program. The digest
  // takes the Rust flags in: a call that sees others names or expects another program.
  it("names the digest where a failure ends the job, records a build and refuses a program of other sources, under the same Rust flags", () => {
    const jobs = new Set(named.map(({ workflow, job: key }) => `${workflow} ${key}`));
    for (const job of jobs) {
      const [workflow, key] = job.split(" ");
      const steps = workflows.get(workflow)!.jobs[key].steps ?? [];
      const calls = inputCalls(workflow, key);
      const programs = new Set(calls.map(({ program }) => program));
      expect(programs.size, job).toBe(job === "checks.yml plan" ? 3 : 1);
      const taken = steps.findIndex((each) => each.uses?.startsWith("actions/upload-artifact") );
      for (const program of programs) {
        const own = calls.filter((call) => call.program === program);
        expect(own.map(({ action }) => action), `${job}: ${program}`).toEqual(["digest", "record", "check"]);
        const [digest, record, check] = own;
        expect(digest.line.trim(), job).toMatch(/^(\w+)="\$\(.*\)"$/);
        expect(record.at, job).toBeGreaterThan(digest.at);
        expect(check.at, job).toBeGreaterThan(record.at);
        expect(check.at, job).toBeLessThan(taken);
        for (const call of own) expect(call.flags, `${job}: ${call.line}`).toEqual(digest.flags);
        expect(digest.flags, `${job}: ${program}`).toEqual(job === "checks.yml plan" ? TEST_ONLY : []);
      }
    }
  });

  it("asks for what a pull request kept only where a pull request runs", () => {
    const own = cacheSteps.filter(({ each }) => String(each.with?.key).startsWith("pull-request-"));
    expect(own.map(({ workflow }) => workflow).sort()).toEqual(["checks.yml", "checks.yml", "checks.yml", "checks.yml"]);
  });
});
