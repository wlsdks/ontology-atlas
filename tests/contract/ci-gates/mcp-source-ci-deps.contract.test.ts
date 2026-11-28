import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { buildImpactPlan, FULL_LANE_COMMANDS } from "../../../scripts/ci/classify-change.mjs";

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

describe("CI builds the MCP program the contract tests start", () => {
  it("the contract suite really contains MCP launch probes", () => {
    const probes = [
      read("tests/contract/security/mcp-vault-safety.contract.test.ts"),
      read("tests/contract/mcp/created-by-client-name.contract.test.ts"),
      read("tests/contract/vault-format/review-mark-authority.contract.test.ts"),
    ].filter((source) => source.includes("mcp/src/index.js"));

    expect(probes.length, "the MCP build gate is idling without a consumer").toBeGreaterThan(2);
  });

  it("every active lane builds the MCP program before its executor, and installs nothing in mcp/", () => {
    const workflow = read(".github/workflows/checks.yml");
    const lanes = ["gates", "unit", "mcp"];
    expect(lanes.length, "the lane inventory is empty").toBeGreaterThan(2);
    for (const lane of lanes) {
      const job = jobBlock(workflow, lane);
      const buildAt = job.indexOf("pnpm mcp:build-binary");
      const runAt = job.indexOf(`node scripts/ci/run-ci-lane.mjs --lane=${lane}`);
      expect(buildAt, `${lane} lost its MCP program build`).toBeGreaterThan(-1);
      expect(runAt, `${lane} lost its executor`).toBeGreaterThan(buildAt);
    }
    const launcherPackage = JSON.parse(read("mcp/package.json")) as Record<string, unknown>;
    expect(launcherPackage.dependencies ?? launcherPackage.devDependencies, "the launcher has no dependencies to install").toBeUndefined();
    expect(workflow, "the launcher has no dependencies to install").not.toContain("pnpm --dir mcp install");
    expect(jobBlock(workflow, "unit")).toContain("NEED_MCP:");
  });

  it("builds the MCP program before any Unit + Contract run that executes contracts", () => {
    const unit = jobBlock(read(".github/workflows/checks.yml"), "unit");
    const buildAt = unit.indexOf("pnpm mcp:build-binary");
    const testAt = unit.indexOf("node scripts/ci/run-ci-lane.mjs --lane=unit");
    const contractPlan = buildImpactPlan({
      files: ["src/widgets/docs-vault/ui/DocsVaultEditor.tsx"],
    });

    expect(FULL_LANE_COMMANDS.unit).toContain("pnpm test:run");
    expect(contractPlan.lanes.unit.contract).toBe("focused");
    expect(contractPlan.lanes.unit.needsMcp).toBe(true);
    expect(buildImpactPlan({ files: [], forceFull: true }).lanes.unit.needsMcp).toBe(true);
    expect(testAt, "Unit job no longer invokes the planned suite").toBeGreaterThan(-1);
    expect(buildAt, "the launcher refuses to start a program that was never built").toBeLessThan(testAt);
  });
});
