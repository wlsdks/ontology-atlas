import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { standingApproval } from "@/features/acp-session/model/permissions/standing-approval";
import { AGENT_FILE_RULES } from "@/entities/agent-files/model/agent-files";
import { CASES } from "../../fixtures/agent-files-cases.mjs";
import { callServerTools } from "../server-session/call-server-tool";

const instructionRecords = CASES.flatMap((c) => c.expected.records).filter((record) => record.kind === "instructions");
const recordSlugs = instructionRecords.map((record) => record.path.replace(/\.md$/, ""));

/** The stems the Rust rule names, so a stem added there is asked of both sides below. */
const ruleSource = readFileSync(
  fileURLToPath(new URL("../../../src-tauri/crates/confined-files/src/slug_rules.rs", import.meta.url)),
  "utf8",
);
const rustStems = [...(/AGENT_INSTRUCTION_FILE_STEMS: \[&str; \d+\] = \[([^\]]*)\]/.exec(ruleSource)?.[1] ?? "").matchAll(/"([^"]+)"/g)]
  .map((match) => match[1]);

const stemSlugs = [...new Set([...rustStems, "agents", "agents.override", "claude", "claude.local", "gemini", "readme", "notes"])]
  .flatMap((stem) => [stem, stem.toUpperCase(), `docs/${stem}`]);
const characterSlugs = [0x00, 0x07, 0x1b, 0x7f, 0x85, 0xad, 0x200b, 0x200e, 0x202e, 0x2028, 0x2029, 0x2060, 0xfeff, 0x41]
  .map((code) => `notes/a${String.fromCodePoint(code)}b`);

/** Why the running server would not write each slug; null when it would. */
const refusals = new Map<string, string | null>();
let vault: string;

const refusedAsInstructions = (slug: string) => /a file coding agents load as their instructions/.test(refusals.get(slug) ?? "");

beforeAll(async () => {
  vault = mkdtempSync(join(tmpdir(), "instruction-files-"));
  const slugs = [...new Set([...recordSlugs, ...stemSlugs, ...characterSlugs])];
  const answers = await callServerTools(
    vault,
    slugs.map((slug) => ({ name: "add_concept", arguments: { slug, kind: "document", title: "Probe" } })),
  );
  slugs.forEach((slug, index) => {
    const { isError, value } = answers[index];
    // On a disk that ignores letter case `notes` meets the `NOTES` written before it: the name was allowed.
    const taken = (value as { errorCode?: string }).errorCode === "already_exists";
    refusals.set(slug, isError && !taken ? JSON.stringify(value) : null);
  });
});

afterAll(() => rmSync(vault, { recursive: true, force: true }));

describe("vault write tools refuse every file the agent-files classifier calls instructions", () => {
  it("has a shared case for every instruction rule the classifier defines", () => {
    const ruled = AGENT_FILE_RULES.filter((rule) => rule.kind === "instructions").map((rule) => rule.id);
    expect([...new Set(instructionRecords.map((record) => record.ruleId))].sort()).toEqual([...ruled].sort());
  });

  it("refuses a write to each instruction file in the shared cases, and takes an ordinary note", () => {
    for (const slug of recordSlugs) expect(refusals.get(slug), slug).not.toBeNull();
    expect(refusals.get("notes")).toBeNull();
    expect(refusals.get("docs/notes")).toBeNull();
  });
});

describe("auto-approve refuses every file the vault write tools refuse as instructions", () => {
  const context = { enabled: true, vaultRoot: "/vault", vaultMcpServerName: "atlas-vault" };
  const vaultEdit = (relativePath: string) => ({
    title: "Edit", toolCallId: "call-1", toolName: "Edit", toolKind: "edit", filePath: `/vault/${relativePath}`,
    rawInput: {}, reviewKind: "permission" as const, pathVerdict: "allow-inside-vault" as const,
    options: [{ optionId: "allow-once", kind: "allow_once", name: "Yes" }],
  });
  const appRefuses = (slug: string) => standingApproval(vaultEdit(`${slug}.md`), context) === null;

  it("refuses an edit of each instruction file in the shared cases", () => {
    for (const { path } of instructionRecords) {
      expect(standingApproval(vaultEdit(path), context), path).toBeNull();
    }
  });

  it("agrees with the server on every instruction stem in any letter case", () => {
    expect(rustStems, "no stem was read from the Rust rule").not.toEqual([]);
    for (const stem of rustStems) expect(refusedAsInstructions(stem), stem).toBe(true);
    for (const slug of stemSlugs) expect(appRefuses(slug), slug).toBe(refusedAsInstructions(slug));
  });

  it("agrees with the server on invisible and control characters", () => {
    for (const slug of characterSlugs) expect(appRefuses(slug), JSON.stringify(slug)).toBe(refusals.get(slug) !== null);
  });
});
