import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path, { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { serverBuildInputs } from "../../../mcp/src/index.js";
import { goldensProgram, helperBuilds } from "../../../scripts/ci/build-helper-programs.mjs";
import { PROGRAMS } from "../../../scripts/ci/program-inputs.mjs";
import { siteDataProgramPath } from "../../../scripts/packaging/build-site-data.mjs";

const ROOT = process.cwd();
const read = (relativePath: string) => readFileSync(join(ROOT, relativePath), "utf8");

type Step = { name: string; uses?: string; run?: string; with?: Record<string, string>; env?: Record<string, string> };
type Job = { needs?: string | string[]; steps: Step[] };

const MCP = "src-tauri/binaries/ontology-atlas-mcp-x86_64-unknown-linux-gnu";
const GOLDENS = "src-tauri/binaries/ontology-atlas-mcp-goldens";
const LAYOUT = "src-tauri/target/local/site-data";
const RULES = "src-tauri/binaries/source-rules";

describe("CI makes the programs the tests start ready once per run", () => {
  const workflow = read(".github/workflows/checks.yml");
  const { plan, checks } = (parse(workflow) as { jobs: Record<string, Job> }).jobs;
  const stepOf = (job: Job, name: string) => job.steps.find((step) => step.name === name)!;
  const build = stepOf(plan, "Build the missing programs").run!;

  // The launcher's staleness check is passed by dating the program after each machine's checkout, which
  // is sound only while the key's digest holds what the launcher dates it against.
  it("restores the built program only on an exact match of a digest that holds every build input", () => {
    expect(stepOf(plan, "Restore the built MCP program").with?.key).toMatch(/-\$\{\{ steps\.inputs\.outputs\.mcp \}\}$/);
    const inputs = serverBuildInputs(ROOT);
    expect(inputs.length, "the launcher names no build inputs").toBeGreaterThan(10);
    expect(PROGRAMS["mcp-server"].files(ROOT)).toEqual(inputs);
  });

  // Two calls, two profiles or two selections of packages each compile the crates the programs share.
  it("compiles the crates the programs share once, and only the goldens' program with pinned inputs", () => {
    expect(build.match(/build-helper-programs\.mjs/g)).toHaveLength(1);
    expect(build).not.toMatch(/\bcargo |build-(?:mcp-binary|site-data)\.mjs|&\s*$/m);
    const select = ["build", "--profile", "local", "--locked", "-p", "mcp-server", "-p", "site-data"];
    const all = helperBuilds({ mcp: true, layout: true }).filter(({ args }) => args[0] === "build");
    for (const { args } of [...all, ...helperBuilds({ mcp: true }).slice(1), ...helperBuilds({ layout: true })]) expect(args.slice(0, select.length)).toEqual(select);
    expect(all.map(({ args, then }) => [then, args.slice(select.length).join(" ")])).toEqual([
      ["goldens", "--features differential-inputs --bin ontology-atlas-mcp-rust --bin site-data"],
      ["mcp", "--bin ontology-atlas-mcp-rust"],
    ]);
  });

  it("checks that the MCP program compiles alone, as it ships, with no library feature only site-data asks for", () => {
    expect(helperBuilds({ mcp: true })[0].args).toEqual(["check", "--profile", "local", "--locked", "-p", "mcp-server"]);
  });

  it("compares the goldens on a machine with the program it is handed, never with the one the MCP tests start", () => {
    expect(path.relative(ROOT, goldensProgram(ROOT)).replaceAll("\\", "/")).toBe(GOLDENS);
    expect(stepOf(checks, "Run the planned checks").env?.ATLAS_MCP_RUST).toBe(`\${{ github.workspace }}/${GOLDENS}`);
    expect(JSON.parse(read("package.json")).scripts["mcp:differential:build"]).toBe("node scripts/mcp/differential/build-program.mjs");
    const handed = (program: string) => spawnSync(process.execPath, ["scripts/mcp/differential/build-program.mjs"], { cwd: ROOT, encoding: "utf8", env: { ...process.env, PATH: "", ATLAS_MCP_RUST: program } });
    expect(handed(process.execPath)).toMatchObject({ status: 0, stderr: "" });
    expect(handed(join(ROOT, "no-such-program"))).toMatchObject({ status: 1, stderr: expect.stringContaining("does not exist") });
  });

  it("holds the crates to their rules with the programs it is handed, whichever command the plan names", () => {
    expect(PROGRAMS["source-rules"].placed(ROOT).replaceAll("\\", "/")).toBe(`${ROOT.replaceAll("\\", "/")}/${RULES}/app_files_inventory${process.platform === "win32" ? ".exe" : ""}`);
    expect(stepOf(checks, "Run the planned checks").env?.ATLAS_SOURCE_RULES).toBe(`\${{ github.workspace }}/${RULES}`);
    expect(build.match(/node scripts\/ci\/source-rules\.mjs --build/g)).toHaveLength(1);
  });

  // A machine that waits inside its own job holds a runner the build may be queued for: with every
  // runner taken by waiting ones the build never starts. So no job polls for another's artifact.
  it("starts the machines after the programs exist, holding no runner meanwhile", () => {
    expect([checks.needs].flat()).toEqual(["plan"]);
    expect(workflow, "a job reads its own run, as one that polls for an artifact does").not.toMatch(/--run-id="?\$(?:GITHUB_RUN_ID|\{\{ github\.run_id)|gh run (?:watch|download)/);
  });

  it("hands every program to each machine, which dates them after the checkout and the Rust cache", () => {
    const upload = stepOf(plan, "Hand the programs to the machines").with!;
    expect(upload.path.trim().split(/\s+/)).toEqual([MCP, GOLDENS, LAYOUT, RULES]);
    // The artifact holds paths below the folder both share.
    expect(stepOf(checks, "Download the programs").with).toEqual({ name: upload.name, path: "src-tauri" });
    expect(stepOf(checks, "Make the programs runnable after the checkout").run?.trim().split("\n")).toEqual([`chmod +x ${MCP} ${GOLDENS} ${LAYOUT}`, `touch ${MCP} ${GOLDENS} ${LAYOUT}`, `chmod -R +x ${RULES}`]);
    expect(LAYOUT, "the client looks for the program elsewhere").toBe(siteDataProgramPath(".", "linux").replaceAll("\\", "/"));
    const order = ["Checkout", "Cache Rust build", "Download the programs", "Make the programs runnable after the checkout", "Run the planned checks"]
      .map((name) => checks.steps.findIndex((step) => step.name === name));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    const placed = ["Cache Rust build", "Restore the built layout program", "Build the missing programs"].map((name) => plan.steps.findIndex((step) => step.name === name));
    expect(placed, "restoring the Rust cache after the layout program takes it away").toEqual([...placed].sort((a, b) => a - b));
  });
});
