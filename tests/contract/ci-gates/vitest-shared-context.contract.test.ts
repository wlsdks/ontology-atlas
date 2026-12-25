import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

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

// Listed on first use, so a run of another case alone starts no listing.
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

const CONTRIBUTOR_ZONE = "Asia/Kolkata";

interface Report {
  testResults: Array<{ name: string; assertionResults: Array<{ title: string; status: string }> }>;
}

/**
 * The planted files of `tests/fixtures/shared-workers/` through the real projects, all in one Vitest:
 * a start costs more than every file in it. It starts in another zone, as a contributor's machine may be.
 */
function runPlanted(): { status: number | null; stderr: string; verdictsOf: (file: RegExp) => Array<{ title: string; status: string }> } {
  const out = mkdtempSync(join(tmpdir(), "atlas-shared-workers-"));
  try {
    const report = join(out, "report.json");
    const run = spawnSync(
      process.execPath,
      [VITEST, "run", "--config=tests/fixtures/shared-workers/vitest.config.ts", `--root=${ROOT}`, "--reporter=json", `--outputFile.json=${report}`],
      { cwd: ROOT, env: nestedEnv({ TZ: CONTRIBUTOR_ZONE, ATLAS_PAGE_LEAK_OUT: join(out, "worker") }), encoding: "utf8" },
    );
    const files = existsSync(report) ? (JSON.parse(readFileSync(report, "utf8")) as Report).testResults : [];
    return { status: run.status, stderr: run.stderr, verdictsOf: (file) => files.filter(({ name }) => file.test(name)).flatMap(({ assertionResults }) => assertionResults) };
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

describe("a worker that goes on to the next file", () => {
  let ran: ReturnType<typeof runPlanted>;
  beforeAll(() => {
    ran = runPlanted();
  });

  /*
   * `vitest.config.ts` sets the zone in the parent before a worker starts, since a worker thread
   * formats in its parent's zone whatever it sets. The run in another zone shows the pin reaches a
   * thread and a child process alike.
   */
  it("formats dates in UTC on a machine in another zone, in a thread and in a child process", () => {
    const verdicts = ran.verdictsOf(/zone\.fixture\.ts$/).map(({ title, status }) => `${status}: ${title}`);
    expect(verdicts.sort(), ran.stderr).toEqual(["passed: reads the clock in UTC in a child process", "passed: reads the clock in UTC in a worker thread"]);
  });

  /*
   * A `jsdom` worker goes on to the next file, so what one file leaves must not reach it. The first
   * planted file leaves something in every place a file can reach and the second looks for each; the
   * second also proves that they shared a worker.
   */
  it("finds nothing of a DOM test file that puts nothing back", () => {
    const verdicts = ran.verdictsOf(/\.fixture\.tsx$/);
    expect(verdicts.filter((test) => test.status !== "passed").map((test) => test.title), ran.stderr).toEqual([]);
    expect(verdicts.length, ran.stderr).toBe(10);
  });

  it("ends the run without an error outside a test", () => {
    expect(ran.status, ran.stderr).toBe(0);
  });
});
