import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AGENT_FILE_RULES } from "@/entities/agent-files/model/agent-files";
import { CASES } from "../../fixtures/agent-files-cases.mjs";
import { callServerTools } from "../server-session/call-server-tool";

const instructionRecords = CASES.flatMap((c) => c.expected.records).filter((record) => record.kind === "instructions");
const recordSlugs = instructionRecords.map((record) => record.path.replace(/\.md$/, ""));

/** The stems the Rust rule names, which the server and the write rule of `agent-writes` both read. */
const ruleSource = readFileSync(
  fileURLToPath(new URL("../../../src-tauri/crates/confined-files/src/slug_rules.rs", import.meta.url)),
  "utf8",
);
const rustStems = [...(/AGENT_INSTRUCTION_FILE_STEMS: \[&str; \d+\] = \[([^\]]*)\]/.exec(ruleSource)?.[1] ?? "").matchAll(/"([^"]+)"/g)]
  .map((match) => match[1]);

const stemSlugs = [...new Set([...rustStems, "agents", "agents.override", "claude", "claude.local", "gemini", "readme", "notes"])]
  .flatMap((stem) => [stem, stem.toUpperCase(), `docs/${stem}`]);
/** Why the running server would not write each slug; null when it would. */
const refusals = new Map<string, string | null>();
let vault: string;

const refusedAsInstructions = (slug: string) => /a file coding agents load as their instructions/.test(refusals.get(slug) ?? "");

beforeAll(async () => {
  vault = mkdtempSync(join(tmpdir(), "instruction-files-"));
  const slugs = [...new Set([...recordSlugs, ...stemSlugs])];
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

describe("the server refuses every stem the shared Rust rule names", () => {
  it("in any letter case", () => {
    expect(rustStems, "no stem was read from the Rust rule").not.toEqual([]);
    for (const stem of rustStems) {
      for (const slug of [stem, stem.toUpperCase(), `docs/${stem}`]) expect(refusedAsInstructions(slug), slug).toBe(true);
    }
    for (const slug of ["readme", "docs/notes"]) expect(refusedAsInstructions(slug), slug).toBe(false);
  });
});
