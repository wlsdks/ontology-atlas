import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { serverBuildInputs } from "../../../mcp/src/index.js";
import { PROGRAMS } from "../../../scripts/ci/program-inputs.mjs";
import { siteDataProgramPath } from "../../../scripts/packaging/build-site-data.mjs";

const ROOT = process.cwd();
const read = (relativePath: string) => readFileSync(join(ROOT, relativePath), "utf8");

type Step = { name: string; uses?: string; run?: string; with?: Record<string, string> };
type Job = { needs?: string | string[]; steps: Step[] };

const MCP = "src-tauri/binaries/ontology-atlas-mcp-x86_64-unknown-linux-gnu";
const LAYOUT = "src-tauri/target/local/site-data";

describe("CI makes the programs the tests start ready once per run", () => {
  const workflow = read(".github/workflows/checks.yml");
  const { plan, checks } = (parse(workflow) as { jobs: Record<string, Job> }).jobs;
  const stepOf = (job: Job, name: string) => job.steps.find((step) => step.name === name)!;
  const build = stepOf(plan, "Build the missing programs").run!;

  // The launcher's staleness check is passed by dating the program after each machine's checkout, which
  // is sound only while the key's digest holds what the launcher dates it against.
  it("restores the built program only on an exact match of a digest that holds every build input", () => {
    const [, lto, units] = /CARGO_PROFILE_RELEASE_LTO=(\w+) CARGO_PROFILE_RELEASE_CODEGEN_UNITS=(\d+)/.exec(build)!;
    expect(stepOf(plan, "Restore the built MCP program").with?.key, "the key names a program built with another profile").toContain(`-lto-${lto}-cgu-${units}-`);
    const inputs = serverBuildInputs(ROOT);
    expect(inputs.length, "the launcher names no build inputs").toBeGreaterThan(10);
    expect(PROGRAMS["mcp-server"].files(ROOT)).toEqual(inputs);
  });

  // Cargo keeps one build per profile, so a goldens build with other settings finds the shared Rust
  // cache full and uses none of it.
  it("builds the goldens program with the profile whose dependencies the shared cache holds", () => {
    const goldens = read("scripts/mcp/differential/build-program.mjs");
    expect(JSON.parse(read("package.json")).scripts["mcp:differential:build"]).toBe("node scripts/mcp/differential/build-program.mjs");
    for (const setting of ["CARGO_PROFILE_RELEASE_LTO", "CARGO_PROFILE_RELEASE_CODEGEN_UNITS"]) {
      const shared = new RegExp(`${setting}=(\\w+)`).exec(build)?.[1];
      expect(shared, `the shared program lost ${setting}`).toBeDefined();
      expect(goldens).toContain(`${setting}: '${shared}'`);
    }
  });

  // A machine that waits inside its own job holds a runner the build may be queued for: with every
  // runner taken by waiting ones the build never starts. So no job polls for another's artifact.
  it("starts the machines after the programs exist, holding no runner meanwhile", () => {
    expect([checks.needs].flat()).toEqual(["plan"]);
    expect(workflow, "a job reads its own run, as one that polls for an artifact does").not.toMatch(/--run-id="?\$(?:GITHUB_RUN_ID|\{\{ github\.run_id)|gh run (?:watch|download)/);
  });

  it("hands both programs to each machine, which dates them after the checkout and the Rust cache", () => {
    const upload = stepOf(plan, "Hand the programs to the machines").with!;
    expect(upload.path.trim().split(/\s+/)).toEqual([MCP, LAYOUT]);
    // The artifact holds paths below the folder both share.
    expect(stepOf(checks, "Download the programs").with).toEqual({ name: upload.name, path: "src-tauri" });
    expect(stepOf(checks, "Make the programs runnable after the checkout").run?.trim().split("\n")).toEqual([`chmod +x ${MCP} ${LAYOUT}`, `touch ${MCP} ${LAYOUT}`]);
    expect(LAYOUT, "the client looks for the program elsewhere").toBe(siteDataProgramPath(".", "linux").replaceAll("\\", "/"));
    const order = ["Checkout", "Cache Rust build", "Download the programs", "Make the programs runnable after the checkout", "Run the planned checks"]
      .map((name) => checks.steps.findIndex((step) => step.name === name));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    const placed = ["Cache Rust build", "Restore the built layout program", "Build the missing programs"].map((name) => plan.steps.findIndex((step) => step.name === name));
    expect(placed, "restoring the Rust cache after the layout program takes it away").toEqual([...placed].sort((a, b) => a - b));
  });
});
