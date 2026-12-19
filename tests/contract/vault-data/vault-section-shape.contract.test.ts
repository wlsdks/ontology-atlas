import { readdirSync, readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { describe, expect, it } from "vitest";

/**
 * Body-section size ratchet for the dogfood vault: it can never grow. A byte cap, not a heading
 * vocabulary, because a section that outgrows the cap holds more than one idea. When the worst
 * section shrinks, lower the cap with it.
 */

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..");
const VAULT_ROOT = join(REPO_ROOT, "docs", "ontology");

/**
 * The largest section in bytes, set from the worst section when the cap was fixed (`Verify the agent
 * loop` in `README.md`).
 */
const SECTION_BYTE_CAP = 1_800;

/**
 * **`## Competency answers` is exempt — it is parsed, not authored.**
 *
 * `src-tauri/crates/project-source/src/competency_evidence.rs` matches this heading exactly, and
 * MCP `finalize_project_meaning` owns its contents. Its size follows the number
 * of qualified domains and capabilities, so capping it would cap the graph.
 *
 * `## Each time` is a repeated-fixes page's list, one line for each fix: its size is a count.
 */
const EXEMPT_HEADINGS = new Set(["Competency answers", "Each time"]);

type Section = { readonly file: string; readonly heading: string; readonly bytes: number };

function markdownFilesUnder(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    // App-owned raw analysis history is metadata, not an authored ontology node.
    if (entry.isDirectory() && entry.name === '.ontology-atlas') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...markdownFilesUnder(full));
    else if (entry.name.endsWith(".md")) found.push(full);
  }
  return found.sort();
}

function sectionsOf(file: string): Section[] {
  const raw = readFileSync(file, "utf8");
  const body = /^---\n[\s\S]*?\n---\n?([\s\S]*)$/.exec(raw)?.[1] ?? raw;
  const parts = body.split(/^## (.+)$/m);
  const relative = file.slice(REPO_ROOT.length + 1);
  const sections: Section[] = [];
  for (let i = 1; i < parts.length; i += 2) {
    const heading = parts[i].trim();
    if (EXEMPT_HEADINGS.has(heading)) continue;
    sections.push({
      file: relative,
      heading,
      bytes: Buffer.byteLength(parts[i + 1] ?? "", "utf8"),
    });
  }
  return sections;
}

const ALL_SECTIONS = markdownFilesUnder(VAULT_ROOT).flatMap(sectionsOf);

describe("dogfood vault body sections hold one idea each", () => {
  it('excludes raw analysis metadata while retaining an oversized authored section', () => {
    const root = mkdtempSync(join(tmpdir(), 'atlas-section-scope-'));
    try {
      mkdirSync(join(root, '.ontology-atlas', 'analyses'), { recursive: true });
      mkdirSync(join(root, 'capabilities'));
      const largeBody = `## One idea\n${'x'.repeat(SECTION_BYTE_CAP + 1)}\n`;
      const node = join(root, 'capabilities', 'review.md');
      writeFileSync(node, largeBody);
      writeFileSync(join(root, '.ontology-atlas', 'analyses', 'run.md'), largeBody);
      expect(markdownFilesUnder(root)).toEqual([node]);
      expect(markdownFilesUnder(root).flatMap(sectionsOf).filter((section) => section.bytes > SECTION_BYTE_CAP)).toHaveLength(1);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it("reads a vault that actually has sections", () => {
    expect(ALL_SECTIONS.length, "the vault walk found no `##` sections").toBeGreaterThan(100);
  });

  it("keeps every section under the cap", () => {
    const over = ALL_SECTIONS.filter((s) => s.bytes > SECTION_BYTE_CAP)
      .sort((a, b) => b.bytes - a.bytes)
      .map((s) => `${s.file} · ## ${s.heading} · ${s.bytes} B`);

    expect(
      over,
      `A vault section outgrew ${SECTION_BYTE_CAP} B. It is holding more than one idea.\n` +
        "Name the second idea under its own heading rather than deleting the text:\n" +
        "rules and limits belong under `Constraints: <topic>` or `<topic> Contract`,\n" +
        "and what is left under the descriptive heading is the part an agent could\n" +
        "have re-derived from the source anyway.\n" +
        over.join("\n"),
    ).toEqual([]);
  });
});
