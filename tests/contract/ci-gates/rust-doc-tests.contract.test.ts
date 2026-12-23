import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import remarkParse from "remark-parse";
import { unified } from "unified";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { rustTestCrates, workspaceMembers } from "../../../scripts/ci/rust-test-crates.mjs";
import { DOC_TEST_ENV, DOC_TESTED, docTestCommand } from "../../../scripts/lib/check-rules/rust-doc-tests.mjs";

/**
 * Only the libraries in DOC_TESTED build doc-tests; every other one says `doctest = false`, since
 * rustdoc compiled every crate for a minute per job to run nothing. A code example in a doc comment would
 * then look tested and never be compiled, so a doc code block names what it holds (```text). To
 * have doc-tests, remove `doctest = false` from that crate, list it in DOC_TESTED
 * (`scripts/lib/check-rules/rust-doc-tests.mjs`) and add a step that runs its `docTestCommand` to the
 * job of `windows-beta-check.yml` that is planned when that crate changes.
 */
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
  .filter((directory) => !(path.basename(directory) in DOC_TESTED));

type WorkflowStep = { if?: string; env?: Record<string, string>; run?: string };

type WorkflowJob = { env?: Record<string, string>; steps?: WorkflowStep[] };

/** Which of the planner's crate sets, and so which job, a change to each crate starts. */
const sets = Object.entries(rustTestCrates(WORKSPACE) as Record<string, string[]>);
const setOf = (crate: string) => sets.find(([, crates]) => crates.includes(crate))?.[0];
const plannedFor = (crate: string) => `\${{ needs.plan.outputs.${setOf(crate)} }}`;

/** The libraries of DOC_TESTED that no step of `workflow` runs, with their environment, whenever they change. */
function withoutAStep(workflow: string): string[] {
  const { jobs } = parse(workflow) as { jobs: Record<string, WorkflowJob> };
  const runs = (crate: string) =>
    Object.values(jobs).filter((job) => job.env?.PLANNED === plannedFor(crate)).flatMap((job) => job.steps ?? []).some(
      (step) =>
        step.run?.trim() === docTestCommand(crate) &&
        step.if === "env.PLANNED == 'true'" &&
        Object.entries(DOC_TEST_ENV).every(([name, value]) => String(step.env?.[name]) === value),
    );
  return Object.keys(DOC_TESTED).filter((crate) => !runs(crate));
}

describe("Rust doc-tests", () => {
  it("run in CI for every library in DOC_TESTED", () => {
    expect(Object.keys(DOC_TESTED).length).toBeGreaterThan(0);
    const workflow = readFileSync(path.join(process.cwd(), ".github/workflows/windows-beta-check.yml"), "utf8");
    expect(withoutAStep(workflow), "add a step that runs `docTestCommand` with DOC_TEST_ENV to the job whose `PLANNED` is the crate's set").toEqual([]);
  });

  it.each([
    ["no step at all", (step: WorkflowStep) => ({ run: `echo ${step.run}` })],
    ["a step without the environment", (step: WorkflowStep) => ({ ...step, env: {} })],
    ["a step that is switched off", (step: WorkflowStep) => ({ ...step, if: "false" })],
  ])("counts %s as not running", (_, change) => {
    const steps = Object.keys(DOC_TESTED).map((crate): WorkflowStep => ({ if: "env.PLANNED == 'true'", env: DOC_TEST_ENV, run: docTestCommand(crate) }));
    const workflow = (written: WorkflowStep[]) =>
      JSON.stringify({ jobs: Object.fromEntries(Object.keys(DOC_TESTED).map((crate, index) => [crate, { env: { PLANNED: plannedFor(crate) }, steps: [written[index]] }])) });
    expect(withoutAStep(workflow(steps))).toEqual([]);
    expect(withoutAStep(workflow(steps.map<WorkflowStep>(change)))).toEqual(Object.keys(DOC_TESTED));
  });

  it("counts a step in a job that a change to its crate does not start as not running", () => {
    const step = (crate: string): WorkflowStep => ({ if: "env.PLANNED == 'true'", env: DOC_TEST_ENV, run: docTestCommand(crate) });
    const elsewhere = { env: { PLANNED: "${{ needs.plan.outputs.windowsLint }}" }, steps: Object.keys(DOC_TESTED).map(step) };
    expect(withoutAStep(JSON.stringify({ jobs: { elsewhere } }))).toEqual(Object.keys(DOC_TESTED));
  });

  it("start again when a crate they are written against changes", () => {
    for (const [crate, against] of Object.entries(DOC_TESTED)) {
      const siblings = [...manifestOf(path.join(WORKSPACE, "crates", crate)).matchAll(/path = "\.\.\/([^"]+)"/g)].map((match) => match[1]);
      expect([...new Set(siblings)].sort(), crate).toEqual([...against].sort());
    }
  });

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
