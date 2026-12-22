import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import remarkParse from "remark-parse";
import { unified } from "unified";
import { describe, expect, it } from "vitest";

import { workspaceMembers } from "../../../scripts/ci/rust-test-crates.mjs";

/**
 * Only the libraries in DOC_TESTED build doc-tests; every other one says `doctest = false`, since
 * rustdoc compiled every crate for a minute per job to run nothing. A code example in a doc comment would
 * then look tested and never be compiled, so a doc code block names what it holds (```text). To
 * have doc-tests, remove `doctest = false` from that crate and add `cargo test --doc -p <crate>` to
 * the jobs of `windows-beta-check.yml`, then list the crate in DOC_TESTED.
 */
const DOC_TESTED: string[] = [
  // Its doc-tests are the additions that must not compile (`src/wrong_additions.rs`).
  "atlas-contract",
];

const WORKSPACE = path.join(process.cwd(), "src-tauri");

/** The words rustdoc reads in a code block's info string and still takes the block for Rust. */
const RUST_WORD = /^(?:rust|should_panic|no_run|compile_fail|test_harness|standalone(?:_crate)?|edition\d+|E\d{4})$/;

/** Whether rustdoc compiles a code block with this info string (`null` for none, or an indented block). */
function isDocTest(info: string | null): boolean {
  const words = (info ?? "").split(/[\s,]+/).filter(Boolean);
  if (words.some((word) => word === "ignore" || word.startsWith("ignore-"))) return false;
  return words.includes("rust") || words.every((word) => RUST_WORD.test(word));
}

type MarkdownNode = { type: string; lang?: string | null; meta?: string | null; position?: { start: { line: number } }; children?: MarkdownNode[] };

function docTestLinesOf(markdown: string): number[] {
  const found: number[] = [];
  const visit = (node: MarkdownNode) => {
    const info = [node.lang, node.meta].filter(Boolean).join(" ") || null;
    if (node.type === "code" && isDocTest(info)) found.push(node.position?.start.line ?? 1);
    node.children?.forEach(visit);
  };
  visit(unified().use(remarkParse).parse(markdown) as MarkdownNode);
  return found;
}

/** The text of each doc comment in a Rust file, without its marks and shared indent, and its first line. */
function docComments(source: string): Array<{ line: number; text: string }> {
  const comments: Array<{ line: number; lines: string[]; mark: string }> = [];
  let open: (typeof comments)[number] | null = null;
  source.split(/\r?\n/).forEach((line, index) => {
    const [, mark, text] = /^\s*(\/\/!|\/\/\/(?!\/))(.*)$/.exec(line) ?? [];
    if (mark === undefined) {
      open = null;
      return;
    }
    if (open?.mark !== mark) {
      open = { line: index + 1, lines: [], mark };
      comments.push(open);
    }
    open.lines.push(text);
  });
  for (const match of source.matchAll(/^[ \t]*\/\*(?:!|\*(?![*/]))([\s\S]*?)\*\//gm)) {
    const lines = match[1].split(/\r?\n/).map((line) => line.replace(/^\s*\*(?!\*)/, ""));
    comments.push({ line: source.slice(0, match.index).split("\n").length, lines, mark: "/**" });
  }
  return comments.map(({ line, lines }) => {
    const indent = Math.min(...lines.filter((text) => text.trim() !== "").map((text) => /^\s*/.exec(text)![0].length));
    return { line, text: lines.map((text) => text.slice(Number.isFinite(indent) ? indent : 0)).join("\n") };
  });
}

/** The line of every doc comment code block in `source` that rustdoc would compile. */
function docTestLines(source: string): number[] {
  return docComments(source)
    .filter(({ text }) => /```|~~~|^ {4}|^\t/m.test(text))
    .flatMap(({ line, text }) => docTestLinesOf(text).map((offset) => line + offset - 1));
}

function rustFiles(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return rustFiles(file);
    return entry.name.endsWith(".rs") ? [file] : [];
  });
}

const manifestOf = (directory: string) => readFileSync(path.join(directory, "Cargo.toml"), "utf8");
const libSection = (manifest: string) => /^\[lib\]\s*$([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(manifest)?.[1] ?? "";
const libraries = [WORKSPACE, ...workspaceMembers(manifestOf(WORKSPACE)).map((member: string) => path.join(WORKSPACE, member))]
  .filter((directory) => existsSync(path.join(directory, "src/lib.rs")))
  .filter((directory) => !DOC_TESTED.includes(path.basename(directory)));

describe("Rust doc-tests", () => {
  it("are off in every library not in DOC_TESTED, so no test run compiles the workspace again to run none", () => {
    expect(libraries.length, "no library found").toBeGreaterThan(30);
    const on = libraries.filter((directory) => !/^doctest\s*=\s*false\s*$/m.test(libSection(manifestOf(directory))));
    expect(
      on.map((directory) => path.relative(process.cwd(), path.join(directory, "Cargo.toml"))),
      "add `doctest = false` under [lib], or list the crate in DOC_TESTED and run its doc-tests in CI",
    ).toEqual([]);
  });

  it("have no code block that looks tested while they are off", () => {
    const files = libraries.flatMap((directory) => rustFiles(path.join(directory, "src")));
    expect(files.length, "no Rust file read").toBeGreaterThan(500);
    const blocks = files.flatMap((file) =>
      docTestLines(readFileSync(file, "utf8")).map((line) => `${path.relative(process.cwd(), file)}:${line}`),
    );
    expect(blocks, "no job compiles these doc examples; name the block ```text, or write a test").toEqual([]);
  });

  it.each([
    ["a fence that names no language", "/// Doubles.\n///\n/// ```\n/// assert_eq!(double(2), 4);\n/// ```\npub fn double() {}", [3]],
    ["a fence named rust in a module comment", "//! ```rust\n//! run();\n//! ```", [1]],
    ["a fence with only rustdoc's own words", "fn a() {}\n    /// ~~~no_run,edition2024\n    /// run();\n    /// ~~~", [2]],
    ["an indented block", "/// Use it so:\n///\n///     run();\nfn run() {}", [3]],
    ["a block comment", "/**\n * Doubles.\n *\n * ```\n * run();\n * ```\n */\nfn run() {}", [4]],
  ])("finds %s", (_, source, lines) => {
    expect(docTestLines(source)).toEqual(lines);
  });

  it.each([
    ["a fence that names another language", "//! ```text\n//! a -> b\n//! ```"],
    ["an ignored example", "/// ```ignore\n/// run();\n/// ```"],
    ["a list item's wrapped text", "/// - one thing\n///   that wraps\n///\n///   and goes on"],
    ["a plain comment", "// ```\n// run();\n// ```\n//// ```\n//// run();"],
  ])("leaves %s alone", (_, source) => {
    expect(docTestLines(source)).toEqual([]);
  });
});
