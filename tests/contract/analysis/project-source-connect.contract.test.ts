/**
 * Project source connect — what a prescription names.
 *
 * The app, the MCP server and the CLI read one receipt through one crate
 * (`src-tauri/crates/project-source`), whose own tests hold the claims, the
 * hash and the receipt. Here the remedy each next action names must be a tool
 * the server registers; the remedies are the script server's, recorded in
 * `tests/fixtures/project-source-golden.json`.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { extractProjectMeaningEvidencePaths } from "../../../src/shared/lib/project-source/project-meaning-evidence";
import type { ProjectSourceActionId } from "../../../src/shared/lib/project-source/project-source-protocol";
import golden from "../../fixtures/project-source-golden.json";

const ROOT = path.resolve(__dirname, "../../..");
const SURFACE = JSON.parse(
  readFileSync(path.join(ROOT, "docs/.generated/mcp-surface.json"), "utf8"),
) as { mcp: { tools: { name: string; arguments: string[] }[] }; cli: { commands: string[] } };

const NEXT_ACTION_IDS = [
  "connect_source",
  "repair_source_binding",
  "measure_source",
  "record_source_role",
  "repair_source_path",
  "review_inventory_limit",
  "remeasure_source",
  "use_current_evidence",
] as const satisfies readonly ProjectSourceActionId[];

describe("persisted competency evidence", () => {
  it("decodes source-range Evidence paths without treating the URI as a filesystem path", () => {
    const sourcePath = `${"segment/".repeat(54)}file.ts`;
    const reference = `source:${sourcePath}#L1-L2@sha256:${"a".repeat(64)}`;
    const body = `## Competency answers\n\n- Evidence: \`README.md\`, \`${reference}\`\n- Paths: \`src/main.ts\``;
    expect(extractProjectMeaningEvidencePaths(body)).toEqual([sourcePath, "README.md", "src/main.ts"].sort());
  });

  it("extracts only exact competency Evidence/Paths rows and fails closed on malformed paths", () => {
    const body = [
      "## Evidence",
      "",
      "Mention src/ghost.ts in ordinary prose.",
      "",
      "## Competency answers",
      "",
      "### scope — answered",
      "",
      "Question",
      "",
      "Answer",
      "",
      "- Evidence: `README.md`, `docs/PRODUCT.md`",
      "- Paths: `.`, `src/review`",
      "",
      "## Next",
      "",
      "- Evidence: `src/outside.ts`",
    ].join("\n");
    const expected = [".", "docs/PRODUCT.md", "README.md", "src/review"];
    expect(extractProjectMeaningEvidencePaths(body)).toEqual(expected);

    const malformed = body.replace("`src/review`", "`../secret` ");
    expect(extractProjectMeaningEvidencePaths(malformed)).toEqual([]);
  });
});

describe("diagnosis is executable", () => {
  it("gives every next-action id a registered tool", () => {
    const toolNames = new Set(SURFACE.mcp.tools.map((tool) => tool.name));
    expect(toolNames.size).toBeGreaterThan(20);
    expect(Object.keys(golden.remedyTools).sort()).toEqual([...NEXT_ACTION_IDS].sort());

    for (const id of NEXT_ACTION_IDS) {
      const remedy = golden.remedyTools[id as keyof typeof golden.remedyTools];
      if (id === "use_current_evidence") {
        expect(remedy).toEqual({ resolvable: false, tool: null });
        continue;
      }
      expect(remedy.tool, id).toBeTruthy();
      expect(toolNames.has(remedy.tool!), `${id} → ${remedy.tool}`).toBe(true);
    }
  });

  it("registers the reversal, not just the write", () => {
    const toolNames = new Set(SURFACE.mcp.tools.map((tool) => tool.name));
    expect(toolNames.has("connect_project_source")).toBe(true);
    expect(toolNames.has("disconnect_project_source")).toBe(true);
    const connect = SURFACE.mcp.tools.find((tool) => tool.name === "connect_project_source");
    expect(connect?.arguments).not.toContain("disconnect");
  });
});
