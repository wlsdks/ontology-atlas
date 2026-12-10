import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * A unit test that fails only because the computer is busy is a defect in the test
 * (`.claude/rules/testing.md`, "The timing rule"). The pre-push hook runs the unit suite in parallel
 * beside the type check and lint, so every case shares the machine with everything else running on
 * it; a case whose verdict or whose finish depends on how fast the clock moves is red on a loaded
 * machine and green on a quiet one.
 *
 * This gate reads the test sources, never a duration, so its own verdict is the same on any machine:
 *
 * | Rule | Range | What it refuses |
 * |---|---|---|
 * | Wall clock | every unit and contract test outside `*.perf.test.*` | an elapsed time read from the clock: `performance.now()` or `Date.now()` minus an earlier reading, `process.hrtime`, `startWorkClock()` |
 * | Real sleep | the same, in a file that never fakes the clock | `await new Promise((resolve) => setTimeout(resolve, n))` with `n` above zero |
 * | Own timeout | the same, ratcheted | a case, suite or hook given its own time limit, or `vi.setConfig` changing one |
 *
 * A measurement belongs in the `perf` project (`*.perf.test.*`, `pnpm test:perf`), which runs alone
 * and never on pre-push. A wait is a condition (`waitFor`, `findBy*`, `expect.poll`) or a fake clock
 * (`vi.useFakeTimers` with `advanceTimersByTimeAsync`). A case that needs more than the 30 s hang
 * detector is too slow for the unit suite: shrink its fixture, share its setup or count its work.
 * `KNOWN_OWN_TIMEOUTS` holds the cases that had their own limit when this gate began, all of them
 * contracts that start a real program (the MCP server, ESLint, a Playwright listing, the release tools); no unit test under
 * `src/` has one. It may only shrink, and a stale row is refused.
 */

const TEST_ROOTS = ["src", "tests/contract"];
const TEST_FILE = /\.(?:test|spec)\.tsx?$/;
const PERF_FILE = /\.perf\.test\.tsx?$/;

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return walk(path);
    return TEST_FILE.test(entry.name) && !PERF_FILE.test(entry.name) ? [path] : [];
  });
}

const TEST_FILES = TEST_ROOTS.flatMap((root) => walk(root)).sort();

export interface Finding {
  path: string;
  line: number;
  text: string;
}

/* The three rules read the same tree; one parse per file serves all of them, and a probe's own text parses fresh. */
const parsed = new Map<string, ts.SourceFile>();

function parse(path: string, text: string): ts.SourceFile {
  const known = parsed.get(path);
  if (known?.text === text) return known;
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  parsed.set(path, file);
  return file;
}

function finding(path: string, file: ts.SourceFile, node: ts.Node): Finding {
  return {
    path,
    line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
    text: node.getText(file).replace(/\s+/g, " ").slice(0, 120),
  };
}

function walkNodes(file: ts.SourceFile, visit: (node: ts.Node) => void) {
  const step = (node: ts.Node) => {
    visit(node);
    ts.forEachChild(node, step);
  };
  step(file);
}

/** `performance.now()` or `Date.now()`. */
function isClockRead(node: ts.Node, file: ts.SourceFile): boolean {
  return ts.isCallExpression(node) && /^(?:performance|Date|globalThis\.performance)\.now$/.test(node.expression.getText(file));
}

function containsClockRead(node: ts.Node, file: ts.SourceFile): boolean {
  if (isClockRead(node, file)) return true;
  let found = false;
  ts.forEachChild(node, (child) => {
    found ||= containsClockRead(child, file);
  });
  return found;
}

/**
 * The names this file binds to a clock reading (`const started = performance.now()`, `deadline = Date.now() + 100`).
 * A name bound to anything else, such as a fixture's age in milliseconds, is an offset, not a reading.
 */
function clockReadingNames(file: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  walkNodes(file, (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && containsClockRead(node.initializer, file)) {
      names.add(node.name.text);
    }
    if (
      ts.isBinaryExpression(node)
      && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
      && ts.isIdentifier(node.left)
      && containsClockRead(node.right, file)
    ) {
      names.add(node.left.text);
    }
  });
  return names;
}

/** Elapsed wall time: a clock read minus an earlier reading (or the reverse), `process.hrtime`, `startWorkClock()`. */
export function wallClockReadings(path: string, text: string): Finding[] {
  if (!/\.now\(|hrtime|startWorkClock/.test(text)) return [];
  const file = parse(path, text);
  const readings = clockReadingNames(file);
  const isReading = (node: ts.Node) => ts.isIdentifier(node) && readings.has(node.text);
  const out: Finding[] = [];
  walkNodes(file, (node) => {
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.MinusToken) {
      const { left, right } = node;
      if ((isClockRead(left, file) && isReading(right)) || (isClockRead(right, file) && isReading(left))) {
        out.push(finding(path, file, node));
      }
    }
    if (ts.isCallExpression(node) && /^(?:process\.hrtime(?:\.bigint)?|startWorkClock)$/.test(node.expression.getText(file))) {
      out.push(finding(path, file, node));
    }
  });
  return out;
}

/** `new Promise((resolve) => setTimeout(resolve, n))` with a literal `n` above zero, in a file that never fakes the clock. */
export function realSleeps(path: string, text: string): Finding[] {
  if (!/setTimeout/.test(text) || /useFakeTimers/.test(text)) return [];
  const file = parse(path, text);
  const out: Finding[] = [];
  walkNodes(file, (node) => {
    if (!ts.isNewExpression(node) || node.expression.getText(file) !== "Promise") return;
    const executor = node.arguments?.[0];
    if (!executor || !(ts.isArrowFunction(executor) || ts.isFunctionExpression(executor))) return;
    const resolve = executor.parameters[0]?.name;
    if (!resolve || !ts.isIdentifier(resolve)) return;
    let sleeps = false;
    const look = (inner: ts.Node) => {
      if (
        ts.isCallExpression(inner)
        && /^(?:globalThis\.|window\.)?setTimeout$/.test(inner.expression.getText(file))
        && inner.arguments[0] !== undefined
        && ts.isIdentifier(inner.arguments[0])
        && inner.arguments[0].text === resolve.text
        && inner.arguments[1] !== undefined
        && ts.isNumericLiteral(inner.arguments[1])
        && Number(inner.arguments[1].text.replace(/_/g, "")) > 0
      ) {
        sleeps = true;
      }
      ts.forEachChild(inner, look);
    };
    look(executor.body);
    if (sleeps) out.push(finding(path, file, node));
  });
  return out;
}

const CASE_CALL = /^(?:it|test|describe|suite|bench)(?:\.(?:each|only|skip|skipIf|runIf|concurrent|sequential|todo|fails))*$/;
const HOOK_CALL = /^(?:beforeAll|beforeEach|afterAll|afterEach)$/;

/** The name a call is made through: `it`, `it.each(table)` reads as `it.each`. */
function calleeName(call: ts.CallExpression, file: ts.SourceFile): string {
  let callee: ts.Expression = call.expression;
  while (ts.isCallExpression(callee)) callee = callee.expression;
  return callee.getText(file).replace(/\s+/g, "");
}

function isTimeLimit(node: ts.Expression): boolean {
  if (ts.isNumericLiteral(node) || ts.isIdentifier(node) || ts.isBinaryExpression(node)) return true;
  return ts.isObjectLiteralExpression(node) && node.properties.some((p) => p.name !== undefined && /^"?timeout"?$/.test(p.name.getText()));
}

/** A case, suite or hook given its own time limit, and `vi.setConfig` changing one. */
export function ownTimeouts(path: string, text: string): Finding[] {
  // Only a text that could hold a limit is parsed: an options key, a value after a closing body, or a number last in a call.
  if (!/timeout|setConfig|[})]\s*,\s*[\w$.]+\s*,?\s*\)|,\s*\d[\d_]*\s*,?\s*\)/i.test(text)) return [];
  const file = parse(path, text);
  const out: Finding[] = [];
  walkNodes(file, (node) => {
    if (!ts.isCallExpression(node)) return;
    const name = calleeName(node, file);
    const args = node.arguments;
    if (CASE_CALL.test(name) && args.length >= 2) {
      // `it(name, options, fn)` and `it(name, fn, limit)`.
      const options = args.length === 3 && ts.isObjectLiteralExpression(args[1]!) ? args[1] : null;
      const trailing = args.length === 3 && !options ? args[2] : null;
      if ((options && isTimeLimit(options)) || (trailing && isTimeLimit(trailing))) out.push(finding(path, file, node));
      return;
    }
    if (HOOK_CALL.test(name) && args.length === 2 && isTimeLimit(args[1]!)) {
      out.push(finding(path, file, node));
      return;
    }
    if (name === "vi.setConfig" && args[0] && /Timeout/.test(args[0].getText(file))) out.push(finding(path, file, node));
  });
  return out;
}

/** Cases with their own limit when this gate began; each row may only fall, and a row at zero is deleted. */
const KNOWN_OWN_TIMEOUTS: Readonly<Record<string, number>> = {
  "tests/contract/analysis/domain-flow-parity.contract.test.ts": 1,
  "tests/contract/analysis/vault-health.contract.test.ts": 2,
  "tests/contract/architecture/closure-scope-lint.contract.test.ts": 2,
  "tests/contract/ci-gates/e2e-change-scope.contract.test.ts": 1,
  "tests/contract/map/neural-impact.contract.test.ts": 2,
  "tests/contract/release/release-preflight.contract.test.ts": 2,
  "tests/contract/security/mcp-vault-safety.contract.test.ts": 4,
  "tests/contract/typography/type-ramp-coverage.contract.test.ts": 5,
};

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const listed = (findings: Finding[]) => findings.map((f) => `${f.path}:${f.line}  ${f.text}`);

describe("unit tests whose verdict does not depend on how busy the machine is", () => {
  it("scans the real test tree, so a pass is not an empty sweep", () => {
    expect(TEST_FILES.length, "test files read").toBeGreaterThan(1000);
    expect(TEST_FILES.some((path) => path.startsWith("tests/contract/")), "contract files read").toBe(true);
    expect(TEST_FILES.some((path) => PERF_FILE.test(path)), "a perf file leaked into the scan").toBe(false);
  });

  it("no unit test reads an elapsed wall time", () => {
    expect(
      listed(TEST_FILES.flatMap((path) => wallClockReadings(path, read(path)))),
      "A wall time is slower under load, so its assertion fails on a busy machine. Count the work the "
      + "regression multiplies, or move the measurement to a `*.perf.test.*` file (.claude/rules/testing.md).",
    ).toEqual([]);
  });

  it("no unit test waits by sleeping on the real clock", () => {
    expect(
      listed(TEST_FILES.flatMap((path) => realSleeps(path, read(path)))),
      "A sleep is too short on a busy machine and wasted on a quiet one. Wait for the condition "
      + "(`waitFor`, `findBy*`, `expect.poll`) or fake the clock and advance it (`vi.useFakeTimers`).",
    ).toEqual([]);
  });

  it("no case gains a time limit of its own beyond the ones it began with", () => {
    const counts = new Map<string, Finding[]>();
    for (const path of TEST_FILES) {
      const found = ownTimeouts(path, read(path));
      if (found.length > 0) counts.set(path, found);
    }
    const grown = [...counts].filter(([path, found]) => found.length > (KNOWN_OWN_TIMEOUTS[path] ?? 0));
    expect(
      grown.flatMap(([, found]) => listed(found)),
      "A case that needs more than the 30 s hang detector is too slow for the unit suite, and a longer "
      + "limit only hides that until the machine is busier. Shrink its fixture, share its setup, count its "
      + "work, or move it to the perf project.",
    ).toEqual([]);
    const stale = Object.entries(KNOWN_OWN_TIMEOUTS).filter(([path, known]) => (counts.get(path)?.length ?? 0) < known);
    expect(
      stale.map(([path, known]) => `${path}: listed ${known}, found ${counts.get(path)?.length ?? 0}`),
      "Lower or delete the row in KNOWN_OWN_TIMEOUTS, so the ratchet keeps what was gained.",
    ).toEqual([]);
  });

  it("probe: each planted shape comes back red, and its load-safe form does not", () => {
    const at = "src/probe.test.ts";
    const red = {
      wall: [
        "const started = performance.now(); work(); expect(performance.now() - started).toBeLessThan(50);",
        "const t0 = Date.now(); await run(); const ms = Date.now() - t0;",
        "const deadline = Date.now() + 100; while (deadline - Date.now() > 0) spin();",
        "const t = process.hrtime.bigint();",
        "const elapsed = startWorkClock();",
      ],
      sleep: [
        "await new Promise((resolve) => setTimeout(resolve, 200));",
        "await new Promise((r) => { setTimeout(r, 1_000); });",
        "await new Promise(function (done) { window.setTimeout(done, 5); });",
      ],
      timeout: [
        "it('runs', () => {}, 60_000);",
        "it('runs', { timeout: 60_000 }, () => {});",
        "it.each([1])('runs %i', () => {}, LIMIT);",
        "it('runs', () => work(), LIMIT);",
        "it('runs', run, 60_000);",
        "describe('suite', { timeout: 1 }, () => {});",
        "beforeAll(async () => {}, 20_000);",
        "vi.setConfig({ testTimeout: 60_000 });",
      ],
    };
    for (const text of red.wall) expect(wallClockReadings(at, text), text).toHaveLength(1);
    for (const text of red.sleep) expect(realSleeps(at, text), text).toHaveLength(1);
    for (const text of red.timeout) expect(ownTimeouts(at, text), text).toHaveLength(1);

    const green = [
      // A fixture timestamp and a frame stamp are offsets, not elapsed time.
      "const at = Date.now() - 3 * 60 * 60 * 1000; const stamp = performance.now() - 4; vi.setSystemTime(Date.now() + HOUR_MS);",
      // A macrotask yield waits for no time.
      "await new Promise((resolve) => setTimeout(resolve, 0));",
      // A condition wait carries its own option, which is not the case's limit.
      "await waitFor(() => expect(x).toBe(1)); it('runs', async () => { await vi.advanceTimersByTimeAsync(1000); });",
      "it('runs', () => {}); describe('suite', () => {}); beforeEach(() => {});",
    ];
    for (const text of green) {
      expect([...wallClockReadings(at, text), ...realSleeps(at, text), ...ownTimeouts(at, text)], text).toEqual([]);
    }
    // A file that fakes the clock advances it instead of waiting on it.
    expect(realSleeps(at, "vi.useFakeTimers(); const after = new Promise((resolve) => setTimeout(resolve, 20));")).toEqual([]);
  });
});
