import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { isMainThread } from "node:worker_threads";

import { describe, expect, it } from "vitest";

import { SWEPT_VITEST_PROJECTS } from "../../../scripts/ci/run-ci-lane.mjs";
import { PAGE_RISKS, SHARED_CONTEXT_RISKS, risksIn } from "../../../scripts/ci/vitest-isolation.mjs";

/**
 * Three Vitest projects reuse a worker for speed, and `vitest.config.ts` keeps from them each file
 * whose text says it must run alone (`scripts/ci/vitest-isolation.mjs`):
 *
 * | Project | Runs | Leaves to its isolated twin |
 * |---|---|---|
 * | `unit-node` | every `src` `.ts` test in one module graph per worker thread (`isolate: false`) | a file that replaces a module or a global another file then reads, or moves the time zone |
 * | `contract-node` | every contract in one module graph per worker thread (`isolate: false`) | the same files as `unit-node` |
 * | `jsdom` | the DOM tests in worker threads that go on from file to file, each file in a page and modules of its own (`vmThreads`) | a file that moves the time zone, which a worker thread cannot do, or replaces what a page keeps, such as its address |
 */
const ROOT = process.cwd();
const PERF_FILE = /\.perf\.test\.tsx?$/;

function walk(dir: string, file: RegExp): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return walk(path, file);
    return file.test(entry.name) && !PERF_FILE.test(entry.name) ? [path] : [];
  });
}

const VITEST = "node_modules/vitest/vitest.mjs";

/** This worker's environment for a nested Vitest, which must not read the worker's own markers. */
function nestedEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("VITEST"))), ...extra };
}

/** Every file each project runs, from Vitest's own resolution of the config. */
function listProjects(): Map<string, string[]> {
  const listed = spawnSync(process.execPath, [VITEST, "list", "--filesOnly", "--json"], {
    cwd: ROOT,
    env: nestedEnv(),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (listed.status !== 0) throw new Error(`vitest list failed:\n${listed.stderr}`);
  const projects = new Map<string, string[]>();
  for (const spec of JSON.parse(listed.stdout) as Array<{ file: string; projectName: string }>) {
    const files = projects.get(spec.projectName) ?? [];
    files.push(relative(ROOT, spec.file).replaceAll("\\", "/"));
    projects.set(spec.projectName, files);
  }
  return projects;
}

// Listed on first use, so the nested zone probe below starts no listing of its own.
let listedProjects: Map<string, string[]> | undefined;
const projects = () => (listedProjects ??= listProjects());
const filesOf = (name: string) => projects().get(name) ?? [];
describe("a test file that must run alone", () => {
  it("says so in its own text, and joins no list", () => {
    const said = (text: string, risks = SHARED_CONTEXT_RISKS) => risksIn(text, risks);
    expect(said(`import { vi } from "vitest";\nvi.mock("./store");\n`)).toEqual(["replaces a module"]);
    expect(said(`afterEach(() => vi.unstubAllGlobals());`)).toEqual(["stubs a global or the environment"]);
    expect(said(`const runtime = globalThis as { isTauri?: boolean };`)).toEqual(["holds the global object in a name"]);
    expect(said(`const value = globalThis.structuredClone(input);`)).toEqual([]);
    expect(said(`// @runs-alone: the scene keeps its folder.\n`)).toEqual(["says why it runs alone"]);
    expect(said(`// @runs-alone:\n`)).toEqual([]);
    expect(said(`process.env.TZ = "Asia/Seoul";`, PAGE_RISKS)).toEqual(["changes the time zone"]);
    expect(said(`vi.stubEnv('TZ', 'UTC');`, PAGE_RISKS)).toEqual(["changes the time zone"]);
    expect(said(`Object.defineProperty(window, "location", {});`, PAGE_RISKS)).toEqual(["replaces what a page keeps"]);
    expect(said(`vi.stubGlobal('document', {});`, PAGE_RISKS)).toEqual(["replaces what a page keeps"]);
    expect(said(`import fs from "node:fs";\n(fs as any).readFileSync = () => "";`, PAGE_RISKS)).toEqual(["writes to a module of Node"]);
    expect(said(`import fs from "node:fs";\nconst text = fs.readFileSync(file);`, PAGE_RISKS)).toEqual([]);
    expect(said(`Object.defineProperty(window.navigator, "language", {});`, PAGE_RISKS)).toEqual([]);
  });

  it.each([
    ["unit-node", "unit-node-isolated", SHARED_CONTEXT_RISKS],
    ["contract-node", "contract-node-isolated", SHARED_CONTEXT_RISKS],
    ["jsdom", "jsdom-forks", PAGE_RISKS],
  ])("is kept out of %s and run in %s", (shared, alone, risks) => {
    const saysSo = (file: string) => risksIn(readFileSync(join(ROOT, file), "utf8"), risks).length > 0;
    expect(filesOf(shared).filter(saysSo)).toEqual([]);
    expect(filesOf(alone).length).toBeGreaterThan(0);
    expect(filesOf(alone).filter((file) => !saysSo(file))).toEqual([]);
  });
});

describe("the CI sweeps", () => {
  it("name every Vitest project but the measurement one", () => {
    expect([...projects().keys()].filter((name) => name !== "perf").sort()).toEqual([...SWEPT_VITEST_PROJECTS].sort());
  });

  it("run every test file exactly once across the projects", () => {
    const swept = SWEPT_VITEST_PROJECTS.flatMap(filesOf);
    expect(swept.length).toBe(new Set(swept).size);
    const expected = [
      ...walk("src", /\.(?:test|spec)\.tsx?$/),
      ...walk("tests/contract", /\.test\.ts$/),
    ];
    expect([...swept].sort()).toEqual(expected.sort());
  });
});

/*
 * `vitest.config.ts` sets the zone in the parent before a worker starts, since a worker thread
 * formats in its parent's zone whatever it sets. A nested Vitest started in another zone, as a
 * contributor's machine may be, shows the pin reaches a thread and a child process alike.
 */
const ZONE_PROBE_TITLE = "reads the clock in UTC in whatever worker runs it";
const CONTRIBUTOR_ZONE = "Asia/Kolkata";

describe("the zone every test formats dates in", () => {
  it(ZONE_PROBE_TITLE, () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe("UTC");
    expect(new Date(Date.UTC(2026, 11, 14, 9, 14)).getHours()).toBe(9);
    const pool = process.env.ATLAS_ZONE_PROBE_POOL;
    if (pool) expect(isMainThread ? "forks" : "threads").toBe(pool);
  });

  it.each(["threads", "forks"])("stays UTC in %s that Vitest starts on a machine in another zone", (pool) => {
    const out = mkdtempSync(join(tmpdir(), "atlas-zone-probe-"));
    try {
      const report = join(out, "report.json");
      const run = spawnSync(
        process.execPath,
        [VITEST, "run", "tests/contract/ci-gates/vitest-shared-context.contract.test.ts", "--project=contract-node-isolated",
          `--pool=${pool}`, `--testNamePattern=${ZONE_PROBE_TITLE}`, "--reporter=json", `--outputFile.json=${report}`],
        { cwd: ROOT, env: nestedEnv({ TZ: CONTRIBUTOR_ZONE, ATLAS_ZONE_PROBE_POOL: pool }), encoding: "utf8" },
      );
      const result = existsSync(report) ? (JSON.parse(readFileSync(report, "utf8")) as { numPassedTests: number; numFailedTests: number }) : null;
      expect({ status: run.status, passed: result?.numPassedTests, failed: result?.numFailedTests }, run.stderr).toEqual({ status: 0, passed: 1, failed: 0 });
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});

/*
 * A `jsdom` worker goes on to the next file, so what one file leaves must not reach it. The first
 * planted file leaves something in every place a file can reach and the second looks for each, both
 * through the real project; the second also proves that they shared a worker.
 */
describe("a DOM test file that puts nothing back", () => {
  it("leaves nothing for the next file in its worker", () => {
    const out = mkdtempSync(join(tmpdir(), "atlas-page-leaks-"));
    try {
      const report = join(out, "report.json");
      const run = spawnSync(
        process.execPath,
        [VITEST, "run", "--config=tests/fixtures/page-leaks/vitest.config.ts", `--root=${ROOT}`, "--reporter=json", `--outputFile.json=${report}`],
        { cwd: ROOT, env: nestedEnv({ ATLAS_PAGE_LEAK_OUT: join(out, "worker") }), encoding: "utf8" },
      );
      const result = existsSync(report)
        ? (JSON.parse(readFileSync(report, "utf8")) as { testResults: Array<{ assertionResults: Array<{ title: string; status: string }> }> })
        : null;
      const verdicts = result?.testResults.flatMap((file) => file.assertionResults) ?? [];
      expect(verdicts.filter((test) => test.status !== "passed").map((test) => test.title), run.stderr).toEqual([]);
      expect({ status: run.status, ran: verdicts.length }, run.stderr).toEqual({ status: 0, ran: 10 });
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
