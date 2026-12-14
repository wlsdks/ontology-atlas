import { readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

import { serverBuildInputs } from "../../../mcp/src/index.js";

const ROOT = process.cwd();
const read = (relativePath: string) => readFileSync(join(ROOT, relativePath), "utf8");

function jobBlock(source: string, jobName: string): string {
  const startMatch = new RegExp(`^  ${jobName}:\\s*$`, "m").exec(source);
  if (!startMatch) throw new Error(`workflow job not found: ${jobName}`);
  const start = startMatch.index;
  const rest = source.slice(start + startMatch[0].length);
  const next = /^  [A-Za-z0-9_-]+:\s*$/m.exec(rest);
  return source.slice(start, next ? start + startMatch[0].length + next.index : source.length);
}

const PROGRAM = "src-tauri/binaries/ontology-atlas-mcp-x86_64-unknown-linux-gnu";

/** One step of a job, from its `- name:` line to the next step. */
function step(job: string, name: string): string {
  const at = job.indexOf(`      - name: ${name}\n`);
  if (at < 0) return "";
  const next = job.indexOf("\n      - ", at + 1);
  return job.slice(at, next < 0 ? job.length : next);
}

describe("CI builds the MCP program the contract tests start once per run", () => {
  const workflow = read(".github/workflows/checks.yml");
  const builder = jobBlock(workflow, "mcp-program");

  // The launcher's staleness check is passed by dating the program after each lane's checkout, which
  // is sound only while the key is the hash of what the launcher dates it against.
  it("restores the built program only on an exact match of one key that hashes every build input", () => {
    const restore = step(builder, "Restore the built MCP program");
    expect(restore, "the build job lost its program restore").toContain("actions/cache/restore@");
    expect(restore, "a near key would hand the lanes a program built from other sources").not.toContain("restore-keys");
    const lto = /CARGO_PROFILE_RELEASE_LTO: "(\w+)"/.exec(builder)?.[1];
    const units = /CARGO_PROFILE_RELEASE_CODEGEN_UNITS: "(\d+)"/.exec(builder)?.[1];
    const key = /key: (mcp-program-.*)/.exec(restore)?.[1] ?? "";
    expect(key, "the key names a program built with another profile").toContain(`-lto-${lto}-cgu-${units}-`);

    const globs = [...key.matchAll(/'([^']+)'/g)].map(([, glob]) => glob);
    const hashed = globs.map(
      (glob) => new RegExp(`^${glob.replace(/[.]/g, "\\.").replace(/\*\*/g, ".+")}$`),
    );
    const inputs = serverBuildInputs(ROOT).map((file: string) => relative(ROOT, file).split(sep).join("/"));
    expect(inputs.length, "the launcher names no build inputs").toBeGreaterThan(10);
    expect(inputs.filter((file: string) => !hashed.some((glob) => glob.test(file)))).toEqual([]);
  });

  it("builds only on a miss, saves only on main, and hands the program to the lanes", () => {
    expect(step(builder, "Build the MCP program")).toContain("steps.mcp-program.outputs.cache-hit != 'true'");
    expect(builder).toContain(
      "SAVE: ${{ github.ref == 'refs/heads/main' && (github.event_name == 'push' || github.event_name == 'schedule') }}",
    );
    const save = step(builder, "Save the built MCP program");
    expect(save).toContain("actions/cache/save@");
    expect(save).toMatch(/if: env\.SAVE == 'true' &&/);
    expect(step(builder, "Cache Rust build")).toContain("save-if: ${{ env.SAVE == 'true' }}");
    const upload = step(builder, "Hand the MCP program to the lanes");
    expect(upload).toContain("actions/upload-artifact@");
    expect(upload).toContain(`path: ${PROGRAM}`);
    expect(upload).toContain("name: mcp-program");
  });

  // Cargo keeps one build per profile, so a goldens build with other settings finds the shared Rust
  // cache full and uses none of it.
  it("builds the goldens program with the profile whose dependencies the shared cache holds", () => {
    const goldens = read("scripts/mcp/differential/build-program.mjs");
    expect(JSON.parse(read("package.json")).scripts["mcp:differential:build"]).toBe("node scripts/mcp/differential/build-program.mjs");
    for (const setting of ["CARGO_PROFILE_RELEASE_LTO", "CARGO_PROFILE_RELEASE_CODEGEN_UNITS"]) {
      const shared = new RegExp(`${setting}: "(\\w+)"`).exec(builder)?.[1];
      expect(shared, `the shared program lost ${setting}`).toBeDefined();
      expect(goldens).toContain(`${setting}: '${shared}'`);
    }
  });

  // A lane starts beside the build and waits only before its download, so the wait must name the
  // builder exactly: a wrong name or artifact would wait for nothing, and a lane without the wait
  // would download before the program exists.
  it("lets each lane that starts the program wait for the build's artifact, then download it", () => {
    const builderName = /^    name: (.+)$/m.exec(builder)?.[1];
    expect(builderName).toBe("MCP program");
    for (const lane of ["gates", "unit", "mcp"]) {
      const job = jobBlock(workflow, lane);
      expect(job, `${lane} waits for the whole build job instead of its artifact`).toMatch(/^    needs: plan$/m);
      expect(job, `${lane} cannot read the run's jobs and artifacts`).toMatch(/^    permissions:\n      actions: read\n      contents: read$/m);
      expect(job, `${lane} builds the program itself`).not.toMatch(/mcp:build-binary|build-mcp-binary|actions\/cache\/(?:save|restore)@/);
      const download = step(job, "Download the MCP program");
      expect(download, `${lane} lost its download`).toContain("name: mcp-program");
      const wait = step(job, "Wait for the MCP program");
      expect(wait, `${lane} downloads without waiting for the build`).toContain("node scripts/ci/wait-for-run-artifact.mjs");
      expect(wait).toContain(`--job="${builderName}"`);
      expect(wait).toContain("--artifact=mcp-program");
      expect(wait).toContain('--run-id="$GITHUB_RUN_ID"');
      expect(/^\s+if: (.*)$/m.exec(wait)?.[1], `${lane} downloads on a run it did not wait on`).toBe(/^\s+if: (.*)$/m.exec(download)?.[1]);
      // The job's ceiling makes room for the wait; the lane's work keeps a ceiling of its own, so a hang
      // there goes red as soon as it did before the wait existed.
      const minutes = (text: string) => Number(/^\s+timeout-minutes: (\d+)$/m.exec(text)?.[1] ?? NaN);
      const work = job.split(/(?=^ {6}- name: )/m).filter((entry) => entry.includes("scripts/ci/run-ci-lane.mjs"));
      expect(work.length, `${lane} lost its work step`).toBeGreaterThan(0);
      for (const entry of work) {
        expect(minutes(entry), `${lane} work has no ceiling of its own`).toBeGreaterThan(0);
        expect(minutes(job), `${lane} cannot fit its wait and its work`).toBeGreaterThanOrEqual(minutes(wait) + minutes(entry));
      }
      const ready = step(job, "Make the MCP program runnable after the checkout");
      expect(ready, `${lane} would start a program without its file mode or dated before the checkout`).toContain(
        `chmod +x ${PROGRAM} && touch ${PROGRAM}`,
      );
      const order = ["Checkout", "Wait for the MCP program", "Download the MCP program", "Make the MCP program runnable after the checkout"].map((name) =>
        job.indexOf(`      - name: ${name}\n`),
      );
      expect(order, `${lane} dates the program before the checkout writes its sources`).toEqual([...order].sort((a, b) => a - b));
      const rust = step(job, "Cache Rust build");
      if (rust) expect(rust, `${lane} saves a Rust cache off main`).toContain("save-if: ${{ github.ref == 'refs/heads/main' }}");
    }
  });
});
