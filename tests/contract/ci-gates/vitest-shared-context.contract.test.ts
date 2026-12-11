import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

import { SWEPT_VITEST_PROJECTS } from "../../../scripts/ci/run-ci-lane.mjs";
import { boundModuleCache } from "../../../scripts/ci/vitest-module-cache.mjs";

/**
 * Three Vitest projects trade isolation for speed (`vitest.config.ts`):
 *
 * | Project | Runs | Refuses |
 * |---|---|---|
 * | `unit-node` | every `src` `.ts` test in one module graph per worker thread (`isolate: false`) | a file that replaces a module or a global another file then reads, or moves the time zone |
 * | `contract-node` | every contract in one module graph per worker thread (`isolate: false`) | the same files as `unit-node` |
 * | `jsdom` | the DOM tests in worker threads, each file still in a fresh module graph | a file that moves the time zone, which a worker thread cannot do |
 *
 * Such a file belongs in `isolatedUnitFiles` (project `unit-node-isolated`),
 * `isolatedContractFiles` (project `contract-node-isolated`) or `forkedDomFiles` (project
 * `jsdom-forks`). The gate reads the test's text, so it is conservative: any `vi.spyOn`
 * counts, though a spy on a local object is harmless, because telling the two apart needs types.
 * A file the text does not show to be unsafe may still be listed; a listed file must exist.
 */
const SHARED_CONTEXT_RISKS: ReadonlyArray<readonly [string, RegExp]> = [
  ["replaces a module", /\bvi\.(?:mock|doMock|unmock|doUnmock|resetModules)\s*\(/],
  ["stubs a global or the environment", /\bvi\.(?:stubGlobal|stubEnv)\s*\(/],
  ["spies on an object", /\bvi\.spyOn\s*\(/],
  [
    "writes `process.env`",
    /process\.env(?:\.\w+|\[[^\]]+\])\s*(?:=(?!=)|\?\?=|\|\|=)|delete\s+process\.env|Object\.assign\(\s*process\.env|process\.env\s*=(?!=)/,
  ],
  [
    "writes a global",
    /\b(?:globalThis|global)\b(?:\s+as\s+[^)]+\))?(?:\.\w+|\[[^\]]+\])\s*(?:=(?!=)|\?\?=)|delete\s+\(?\s*(?:globalThis|global)\b|Object\.(?:defineProperty|assign)\(\s*(?:globalThis|global)\b/,
  ],
  ["holds the global object in a name", /(?:=|\(|,)\s*\(?\s*(?:globalThis|global)\b(?!\s*\.\w+\s*\()(?:\s+as\b|\s*[;,)])/],
  ["replaces a built-in", /\b(?:Date|Math|console|performance|crypto)\.\w+\s*=(?!=)/],
  ["fakes the clock", /\bvi\.(?:useFakeTimers|setSystemTime)\s*\(/],
  ["changes the working folder", /process\.chdir\s*\(/],
];
/* `process.env.TZ` set in a worker thread does not reach the time zone the thread formats in. */
const THREAD_RISKS: ReadonlyArray<readonly [string, RegExp]> = [
  ["changes the time zone", /vi\.stubEnv\(\s*["'`]TZ["'`]|process\.env(?:\.TZ|\[["'`]TZ["'`]\])\s*(?:=(?!=)|\?\?=)|delete\s+process\.env(?:\.TZ|\[)/],
  ["changes the working folder", /process\.chdir\s*\(/],
];

const ROOT = process.cwd();
const PERF_FILE = /\.perf\.test\.tsx?$/;

function risksIn(text: string, risks: ReadonlyArray<readonly [string, RegExp]>): string[] {
  return risks.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}

/** The string literals of `const <name> = [ ... ];` in `vitest.config.ts`. */
function configList(name: string): string[] {
  const source = readFileSync(join(ROOT, "vitest.config.ts"), "utf8");
  const body = new RegExp(`const ${name} = \\[([^\\]]*)\\];`).exec(source)?.[1];
  if (body === undefined) throw new Error(`vitest.config.ts has no \`const ${name} = [...]\``);
  return [...body.matchAll(/['"]([^'"]+)['"]/g)].map((match) => match[1]);
}

function walk(dir: string, file: RegExp): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return walk(path, file);
    return file.test(entry.name) && !PERF_FILE.test(entry.name) ? [path] : [];
  });
}

/** Every file each project runs, from Vitest's own resolution of the config. */
function listProjects(): Map<string, string[]> {
  // A nested Vitest started from a worker must not read the worker's own markers.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("VITEST")));
  const listed = spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", "list", "--filesOnly", "--json"], {
    cwd: ROOT,
    env,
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

const projects = listProjects();
const filesOf = (name: string) => projects.get(name) ?? [];
const isolatedUnitFiles = configList("isolatedUnitFiles");
const isolatedContractFiles = configList("isolatedContractFiles");
const forkedDomFiles = configList("forkedDomFiles");

function unsafe(files: string[], risks: ReadonlyArray<readonly [string, RegExp]>): string[] {
  return files.flatMap((file) => {
    const found = risksIn(readFileSync(join(ROOT, file), "utf8"), risks);
    return found.length ? [`${file}: ${found.join(", ")}`] : [];
  });
}

describe("the Vitest projects that share a worker", () => {
  it("run no file that replaces what another file reads", () => {
    expect(unsafe(filesOf("unit-node"), SHARED_CONTEXT_RISKS)).toEqual([]);
    expect(unsafe(filesOf("contract-node"), SHARED_CONTEXT_RISKS)).toEqual([]);
  });

  it("run no DOM file in a thread that moves the time zone", () => {
    expect(unsafe(filesOf("jsdom"), THREAD_RISKS)).toEqual([]);
  });

  it("list only files that exist, each in the project the list names", () => {
    expect(isolatedUnitFiles.length).toBeGreaterThan(0);
    expect(isolatedContractFiles.length).toBeGreaterThan(0);
    expect(forkedDomFiles.length).toBeGreaterThan(0);
    const listed = [...isolatedUnitFiles, ...isolatedContractFiles, ...forkedDomFiles];
    expect(listed.filter((file) => !existsSync(join(ROOT, file)))).toEqual([]);
    expect([...filesOf("unit-node-isolated")].sort()).toEqual([...isolatedUnitFiles].sort());
    expect([...filesOf("contract-node-isolated")].sort()).toEqual([...isolatedContractFiles].sort());
    expect([...filesOf("jsdom-forks")].sort()).toEqual([...forkedDomFiles].sort());
  });

  it("catch a planted risk in a shared file until it is listed", () => {
    const planted = `import { vi } from "vitest";\nvi.mock("./store");\n`;
    expect(risksIn(planted, SHARED_CONTEXT_RISKS)).toEqual(["replaces a module"]);
    expect(risksIn(`process.env.TZ = "Asia/Seoul";`, THREAD_RISKS)).toEqual(["changes the time zone"]);
    expect(risksIn(`vi.stubEnv('TZ', 'UTC');`, THREAD_RISKS)).toEqual(["changes the time zone"]);
    expect(risksIn(`const runtime = globalThis as { isTauri?: boolean };`, SHARED_CONTEXT_RISKS)).toEqual([
      "holds the global object in a name",
    ]);
    expect(risksIn(`const value = globalThis.structuredClone(input);`, SHARED_CONTEXT_RISKS)).toEqual([]);
  });
});

describe("the CI sweeps", () => {
  it("name every Vitest project but the measurement one", () => {
    expect([...projects.keys()].filter((name) => name !== "perf").sort()).toEqual([...SWEPT_VITEST_PROJECTS].sort());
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

describe("the transformed-module cache", () => {
  function cacheWith(bytes: number): string {
    const dir = mkdtempSync(join(tmpdir(), "vitest-module-cache-"));
    writeFileSync(join(dir, "module"), Buffer.alloc(bytes));
    return dir;
  }

  it("keeps a folder within the limit", () => {
    const dir = cacheWith(10);
    try {
      expect(boundModuleCache(dir, 10)).toEqual({ bytes: 10, cleared: false });
      expect(readdirSync(dir)).toEqual(["module"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("empties a folder past the limit and leaves it in place", () => {
    const dir = cacheWith(11);
    try {
      expect(boundModuleCache(dir, 10)).toEqual({ bytes: 11, cleared: true });
      expect(readdirSync(dir)).toEqual([]);
      expect(readdirSync(join(dir, "..")).filter((name) => name.startsWith(`${dir.split("/").pop()}.cleared-`))).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("weighs a missing folder as empty", () => {
    expect(boundModuleCache(join(tmpdir(), "vitest-module-cache-absent"), 0)).toEqual({ bytes: 0, cleared: false });
  });
});
