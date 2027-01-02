import { readFileSync } from "node:fs";
import { join } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { everyNode as walkNodes } from "../../helpers/parsed-source";
import { repositoryFiles } from "../../helpers/repository-files";
import { MAY_WALK, verdictOn, walksIn } from "./repository-walks";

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
 * | Wall clock | every unit and contract test, and every `*.test.mjs` under `scripts/` and `mcp/`, outside `*.perf.test.*` | an elapsed time read from the clock: `performance.now()`, `Date.now()` or `new Date().getTime()` minus or compared with an earlier reading (`while (Date.now() < deadline)`), `process.hrtime`, `startWorkClock()` |
 * | Real sleep | the same, where no fake clock runs (the case, a setup hook of its suite, or the file) | `new Promise((resolve) => setTimeout(resolve, n))` or `setTimeout(() => resolve(), n)` with `n` anything but `0`, and `node:timers/promises`' `setTimeout(n)` no abort signal ends |
 * | Own wait limit | the same | `waitFor`, `vi.waitUntil`, `findBy*` or `expect.poll` given its own `timeout` |
 * | Own timeout | the same, ratcheted | a case, suite or hook given its own time limit, or `vi.setConfig` changing one |
 * | Walk over output | the same, the browser specs and every module under `tests/` | a walk of every folder under one that also holds build output or installed packages (`src-tauri`, `mcp`, the root), whose cost and answer are what the computer has built; `repositoryFiles` asks Git instead |
 * | Sweep under `src/` | the unit tests under `src/` | a walk of any folder of the repository: no import names the files such a test judges, so a slice's own checks pass it by. Under `tests/contract/` every change runs it |
 *
 * A measurement belongs in the `perf` project (`*.perf.test.*`, `pnpm test:perf`), which runs alone
 * and never on pre-push. A wait is a condition (`waitFor`, `findBy*`, `expect.poll`) or a fake clock
 * (`vi.useFakeTimers` with `advanceTimersByTimeAsync`). A case that needs more than the 30 s hang
 * detector is too slow for the unit suite: shrink its fixture, share its setup or count its work.
 * `KNOWN_WIDENED` holds what the tree held when the gate widened to the shapes after the first three,
 * each with its reason. `KNOWN_OWN_TIMEOUTS` holds the cases that had their own limit when this gate began, all of them
 * contracts that start a real program (the MCP server, ESLint, a Playwright listing, the release tools); no unit test under
 * `src/` has one. It only fails when a file grows past its row; lowering a row is optional.
 */

/** Vitest's unit and contract tests, and the Node test runner's script and MCP tests. */
const TEST_ROOTS: ReadonlyArray<readonly [string, RegExp]> = [
  ["src", /\.(?:test|spec)\.tsx?$/],
  ["tests/contract", /\.(?:test|spec)\.tsx?$/],
  ["scripts", /\.test\.mjs$/],
  ["mcp", /\.test\.mjs$/],
];
const PERF_FILE = /\.perf\.test\.(?:tsx?|mjs)$/;

/* Git is asked once, for all three lists below. */
const FILES = repositoryFiles([...TEST_ROOTS.map(([root]) => root), "tests", "package.json", ":(glob)*/package.json", ":(glob)**/Cargo.lock"]);

const TEST_FILES = FILES.filter((path) => TEST_ROOTS.some(([root, testFile]) => path.startsWith(`${root}/`) && testFile.test(path)) && !PERF_FILE.test(path));

/** Every file whose walk runs in a test: the above, the measurements, the browser specs and what they share. */
const WALKERS = [...new Set([...TEST_FILES, ...FILES.filter((path) => /^(?:src|tests)\//.test(path) && PERF_FILE.test(path) || /^tests\/(?!fixtures\/).*\.(?:ts|mjs)$/.test(path))])];

/** What the computer builds or installs inside the repository: beside each package and the Rust workspace. */
const OUTPUTS = [
  ...FILES.filter((path) => /^(?:[^/]+\/)?package\.json$/.test(path)).map((path) => path.replace("package.json", "node_modules")),
  ...FILES.filter((path) => /(?:^|\/)Cargo\.lock$/.test(path)).map((path) => path.replace("Cargo.lock", "target")),
];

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
  const kind = path.endsWith(".tsx") ? ts.ScriptKind.TSX : path.endsWith(".mjs") ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, kind);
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

/** `new Date()` with no argument: the clock's present moment, not a fixture's date. */
function isPresentDate(node: ts.Node, file: ts.SourceFile): boolean {
  return ts.isNewExpression(node) && node.expression.getText(file) === "Date" && (node.arguments?.length ?? 0) === 0;
}

/** `performance.now()`, `Date.now()`, or `new Date().getTime()`. */
function isClockRead(node: ts.Node, file: ts.SourceFile): boolean {
  if (!ts.isCallExpression(node)) return false;
  if (/^(?:performance|Date|globalThis\.performance)\.now$/.test(node.expression.getText(file))) return true;
  const callee = node.expression;
  return ts.isPropertyAccessExpression(callee)
    && /^(?:getTime|valueOf)$/.test(callee.name.text)
    && isPresentDate(ts.isParenthesizedExpression(callee.expression) ? callee.expression.expression : callee.expression, file);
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
 * The names this file binds to a clock reading (`const started = performance.now()`, `deadline = Date.now() + 100`),
 * and those bound to the present `Date` (`const started = new Date()`), read through `getTime()`.
 * A name bound to anything else, such as a fixture's age in milliseconds, is an offset, not a reading.
 */
function clockReadingNames(file: ts.SourceFile): { readings: Set<string>; dates: Set<string> } {
  const readings = new Set<string>();
  const dates = new Set<string>();
  const bind = (name: string, value: ts.Expression) => {
    if (containsClockRead(value, file)) readings.add(name);
    else if (isPresentDate(value, file)) dates.add(name);
  };
  walkNodes(file, (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) bind(node.name.text, node.initializer);
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(node.left)) {
      bind(node.left.text, node.right);
    }
  });
  return { readings, dates };
}

const ORDERING = new Set([
  ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanToken,
  ts.SyntaxKind.GreaterThanEqualsToken,
]);

/**
 * Elapsed wall time: a clock read minus an earlier reading (or the reverse, or two readings), a clock
 * read compared with a reading (`while (Date.now() < deadline)`), `process.hrtime`, `startWorkClock()`.
 */
export function wallClockReadings(path: string, text: string): Finding[] {
  if (!/\.now\(|hrtime|startWorkClock|new Date\(\)/.test(text)) return [];
  const file = parse(path, text);
  const { readings, dates } = clockReadingNames(file);
  const isReading = (node: ts.Node) => {
    if (ts.isIdentifier(node)) return readings.has(node.text);
    return ts.isCallExpression(node)
      && ts.isPropertyAccessExpression(node.expression)
      && /^(?:getTime|valueOf)$/.test(node.expression.name.text)
      && ts.isIdentifier(node.expression.expression)
      && dates.has(node.expression.expression.text);
  };
  const isNow = (node: ts.Node) => isClockRead(node, file) || isReading(node);
  const out: Finding[] = [];
  walkNodes(file, (node) => {
    if (!ts.isBinaryExpression(node)) return;
    const { left, right, operatorToken } = node;
    if (operatorToken.kind === ts.SyntaxKind.MinusToken && isNow(left) && isNow(right) && !(isClockRead(left, file) && isClockRead(right, file))) {
      out.push(finding(path, file, node));
    }
    if (ORDERING.has(operatorToken.kind) && ((isClockRead(left, file) && isReading(right)) || (isClockRead(right, file) && isReading(left)))) {
      out.push(finding(path, file, node));
    }
  });
  walkNodes(file, (node) => {
    if (ts.isCallExpression(node) && /^(?:process\.hrtime(?:\.bigint)?|startWorkClock)$/.test(node.expression.getText(file))) {
      out.push(finding(path, file, node));
    }
  });
  return out;
}

/** A delay that is no wait: none, or a literal zero (a macrotask yield). */
function isYield(delay: ts.Expression | undefined): boolean {
  return delay === undefined || (ts.isNumericLiteral(delay) && Number(delay.text.replace(/_/g, "")) === 0);
}

type FunctionNode = ts.ArrowFunction | ts.FunctionExpression | ts.FunctionDeclaration;
const isFunctionNode = (node: ts.Node): node is FunctionNode =>
  ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node);

function containsCall(node: ts.Node, file: ts.SourceFile, matches: (call: ts.CallExpression) => boolean): boolean {
  if (ts.isCallExpression(node) && matches(node)) return true;
  let found = false;
  ts.forEachChild(node, (child) => {
    found ||= containsCall(child, file, matches);
  });
  return found;
}

/** `vi.useFakeTimers()` or `mock.timers.enable()`, unless its list of faked timers leaves `setTimeout` out. */
function fakesTimeouts(call: ts.CallExpression, file: ts.SourceFile): boolean {
  if (!/(?:^|\.)useFakeTimers$|(?:^|\.)timers\.enable$/.test(call.expression.getText(file))) return false;
  const options = call.arguments[0];
  if (!options || !ts.isObjectLiteralExpression(options)) return true;
  const list = options.properties.find((p) => p.name !== undefined && /^["']?(?:toFake|apis)["']?$/.test(p.name.getText(file)));
  if (!list || !ts.isPropertyAssignment(list) || !ts.isArrayLiteralExpression(list.initializer)) return true;
  return list.initializer.elements.some((element) => ts.isStringLiteralLike(element) && element.text === "setTimeout");
}

const SETUP_CALL = /^(?:beforeAll|beforeEach|before)$/;

/**
 * Whether the clock is fake where `node` runs: its own case or hook fakes it, or a setup hook in an
 * enclosing suite (or the file) does. A fake clock in a sibling case leaves this one on the real clock.
 */
function fakedAt(node: ts.Node, file: ts.SourceFile): boolean {
  const fakes = (scope: ts.Node) => containsCall(scope, file, (call) => fakesTimeouts(call, file));
  for (let at: ts.Node | undefined = node.parent; at; at = at.parent) {
    if (isFunctionNode(at) && at.parent && ts.isCallExpression(at.parent) && at.parent.arguments.some((arg) => arg === at)) {
      const name = calleeName(at.parent, file);
      const isSuite = /^(?:describe|suite)\b/.test(name);
      if (((CASE_CALL.test(name) && !isSuite) || HOOK_CALL.test(name) || SETUP_CALL.test(name)) && at.body && fakes(at.body)) return true;
    }
    const statements = ts.isSourceFile(at)
      ? at.statements
      : isFunctionNode(at) && at.body && ts.isBlock(at.body) ? at.body.statements : null;
    // `vi.useFakeTimers()` run as its scope loads, or in a setup hook of that scope.
    for (const statement of statements ?? []) {
      if (!ts.isExpressionStatement(statement) || !ts.isCallExpression(statement.expression)) continue;
      const call = statement.expression;
      if (fakesTimeouts(call, file) || (SETUP_CALL.test(calleeName(call, file)) && fakes(statement))) return true;
    }
  }
  return false;
}

/** The local names `node:timers/promises` binds: its `setTimeout`, and the module itself. */
function promiseTimerNames(file: ts.SourceFile): { sleeps: Set<string>; modules: Set<string> } {
  const sleeps = new Set<string>();
  const modules = new Set<string>();
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (!/^(?:node:)?timers\/promises$/.test(statement.moduleSpecifier.text)) continue;
    const clause = statement.importClause;
    if (clause?.name) modules.add(clause.name.text);
    const bindings = clause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) modules.add(bindings.name.text);
    if (bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        if ((element.propertyName ?? element.name).text === "setTimeout") sleeps.add(element.name.text);
      }
    }
  }
  return { sleeps, modules };
}

/** `setTimeout(n, value, { signal })`: a hold an abort ends, standing in for a peer that never answers. */
function endsOnAbort(call: ts.CallExpression, file: ts.SourceFile): boolean {
  const options = call.arguments[2];
  return options !== undefined
    && ts.isObjectLiteralExpression(options)
    && options.properties.some((p) => p.name !== undefined && p.name.getText(file) === "signal" || ts.isShorthandPropertyAssignment(p) && p.name.text === "signal");
}

/**
 * A wait on the real clock: `new Promise((resolve) => setTimeout(resolve, n))`, also written
 * `setTimeout(() => resolve(), n)`, with `n` anything but zero; or `node:timers/promises`'
 * `setTimeout(n)` that no abort signal ends. Exempt where the clock is fake (`fakedAt`).
 */
export function realSleeps(path: string, text: string): Finding[] {
  if (!/setTimeout/.test(text) || !/\bPromise\b|timers\/promises/.test(text)) return [];
  const file = parse(path, text);
  const { sleeps: sleepNames, modules } = promiseTimerNames(file);
  const out: Finding[] = [];
  const isTimeoutCall = (call: ts.CallExpression) => /^(?:globalThis\.|window\.)?setTimeout$/.test(call.expression.getText(file));
  walkNodes(file, (node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const promised = (ts.isIdentifier(callee) && sleepNames.has(callee.text))
        || (ts.isPropertyAccessExpression(callee) && callee.name.text === "setTimeout" && ts.isIdentifier(callee.expression) && modules.has(callee.expression.text));
      if (promised && !isYield(node.arguments[0]) && !endsOnAbort(node, file) && !fakedAt(node, file)) out.push(finding(path, file, node));
      return;
    }
    if (!ts.isNewExpression(node) || node.expression.getText(file) !== "Promise") return;
    const executor = node.arguments?.[0];
    if (!executor || !(ts.isArrowFunction(executor) || ts.isFunctionExpression(executor))) return;
    const resolve = executor.parameters[0]?.name;
    if (!resolve || !ts.isIdentifier(resolve)) return;
    const callsResolve = (call: ts.CallExpression) => ts.isIdentifier(call.expression) && call.expression.text === resolve.text;
    const sleeps = containsCall(executor.body, file, (call) => {
      if (!isTimeoutCall(call) || isYield(call.arguments[1])) return false;
      const fire = call.arguments[0];
      if (!fire) return false;
      if (ts.isIdentifier(fire)) return fire.text === resolve.text;
      return (ts.isArrowFunction(fire) || ts.isFunctionExpression(fire)) && containsCall(fire.body, file, callsResolve);
    });
    if (sleeps && !fakedAt(node, file)) out.push(finding(path, file, node));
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

const CONDITION_WAIT = /^(?:waitFor|waitUntil|poll|find(?:All)?By\w+)$/;

/** A condition wait (`waitFor`, `vi.waitUntil`, `findBy*`, `expect.poll`) given its own `timeout`. */
export function ownWaitLimits(path: string, text: string): Finding[] {
  if (!/timeout/.test(text) || !/waitFor|waitUntil|poll|find(?:All)?By/.test(text)) return [];
  const file = parse(path, text);
  const out: Finding[] = [];
  walkNodes(file, (node) => {
    if (!ts.isCallExpression(node)) return;
    const callee = node.expression;
    const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isIdentifier(callee) ? callee.text : "";
    if (!CONDITION_WAIT.test(name)) return;
    const limited = node.arguments.some(
      (arg) => ts.isObjectLiteralExpression(arg) && arg.properties.some((p) => p.name !== undefined && /^["']?timeout["']?$/.test(p.name.getText(file))),
    );
    if (limited) out.push(finding(path, file, node));
  });
  return out;
}

/** Cases with their own limit when this gate began; each row may only fall, and a row at zero is deleted. */
const KNOWN_OWN_TIMEOUTS: Readonly<Record<string, number>> = {
  "tests/contract/analysis/domain-flow-parity.contract.test.ts": 1,
  "tests/contract/analysis/vault-health.contract.test.ts": 2,
  "tests/contract/architecture/closure-scope-lint.contract.test.ts": 2,
  "tests/contract/map/neural-impact.contract.test.ts": 2,
  "tests/contract/release/release-preflight.contract.test.ts": 2,
  "tests/contract/typography/type-ramp-coverage.contract.test.ts": 5,
};

/**
 * Findings already in the tree when the gate widened to them (condition-wait limits, clock
 * comparisons, sleeps in a file that fakes the clock elsewhere, `node:timers/promises`, and the Node
 * test runner's script and MCP tests), each with why it stands until its owner fixes it. Only growth
 * past a row fails; a row above the tree may be lowered by anyone.
 */
const KNOWN_WIDENED: Readonly<Record<"wall" | "sleep" | "wait", Readonly<Record<string, { count: number; why: string }>>>> = {
  wall: {},
  sleep: {},
  wait: {},
};

/**
 * Walks whose folder the source does not write out, each looked up by hand. A new one is refused, so a
 * walk of the whole repository cannot hide behind a variable.
 */
const KNOWN_UNTOLD: Readonly<Record<string, { count: number; starts: string }>> = {
  "scripts/ci/classify-change.test.mjs": { count: 1, starts: "the test patterns package.json hands to node --test" },
  "scripts/docs-vault/build-docs-vault.test.mjs": { count: 1, starts: "samples/storefront and its Korean copy" },
  "tests/contract/analysis/domain-flow-parity.contract.test.ts": { count: 1, starts: "docs/ontology and samples/storefront" },
  "tests/contract/architecture/person-mints-taken-once.contract.test.ts": { count: 1, starts: "src-tauri/src and each crate's src" },
  "tests/contract/ci-gates/rust-doc-tests.contract.test.ts": { count: 1, starts: "the src folder of each workspace member" },
  "tests/contract/ci-gates/unread-rust-code.contract.test.ts": { count: 1, starts: "the src, benches and examples of each workspace member" },
  "tests/contract/design/workshop-text-ink.contract.test.ts": { count: 1, starts: "Workshop's folders under src" },
  "tests/contract/lib/probe-selectors.ts": { count: 1, starts: "src and app" },
  "tests/contract/release/release-asset-paths.contract.test.ts": { count: 2, starts: "a temporary folder" },
  "tests/differential/support/source-snapshot.mjs": { count: 1, starts: "a case's copy in a temporary folder" },
  "tests/differential/support/vault-fixtures.mjs": { count: 1, starts: "a case's copy in a temporary folder" },
  "tests/helpers/translation-reads.ts": { count: 1, starts: "a route folder" },
};

/** The findings of each file that grew past its row in `known`. */
function ratchet(findings: Finding[], known: Readonly<Record<string, { count: number }>>) {
  const counts = new Map<string, Finding[]>();
  for (const found of findings) counts.set(found.path, [...(counts.get(found.path) ?? []), found]);
  const grown = [...counts].filter(([path, found]) => found.length > (known[path]?.count ?? 0)).flatMap(([, found]) => listed(found));
  return { grown };
}

/* Five rules read the same files, so each is read once. */
const texts = new Map<string, string>();
function read(path: string): string {
  const text = texts.get(path) ?? readFileSync(join(process.cwd(), path), "utf8");
  texts.set(path, text);
  return text;
}
const listed = (findings: Finding[]) => findings.map((f) => `${f.path}:${f.line}  ${f.text}`);

describe("unit tests whose verdict does not depend on how busy the machine is", () => {
  it("scans the real test tree, so a pass is not an empty sweep", () => {
    expect(TEST_FILES.length, "test files read").toBeGreaterThan(1000);
    expect(TEST_FILES.some((path) => path.startsWith("tests/contract/")), "contract files read").toBe(true);
    expect(TEST_FILES.some((path) => PERF_FILE.test(path)), "a perf file leaked into the scan").toBe(false);
  });

  it("no unit test reads an elapsed wall time", () => {
    const { grown } = ratchet(TEST_FILES.flatMap((path) => wallClockReadings(path, read(path))), KNOWN_WIDENED.wall);
    expect(
      grown,
      "A wall time is slower under load, so its assertion fails on a busy machine. Count the work the "
      + "regression multiplies, or move the measurement to a `*.perf.test.*` file (.claude/rules/testing.md).",
    ).toEqual([]);
  });

  it("no unit test waits by sleeping on the real clock", () => {
    const { grown } = ratchet(TEST_FILES.flatMap((path) => realSleeps(path, read(path))), KNOWN_WIDENED.sleep);
    expect(
      grown,
      "A sleep is too short on a busy machine and wasted on a quiet one. Wait for the condition "
      + "(`waitFor`, `findBy*`, `expect.poll`) or fake the clock and advance it (`vi.useFakeTimers`).",
    ).toEqual([]);
  });

  it("no condition wait carries a time limit of its own", () => {
    const { grown } = ratchet(TEST_FILES.flatMap((path) => ownWaitLimits(path, read(path))), KNOWN_WIDENED.wait);
    expect(
      grown,
      "A shorter wait limit fails a condition that a busy machine reaches late, and a longer one hides "
      + "a slow test. Leave the shared hang detector (`asyncUtilTimeout`, 15 s) in charge; when the test "
      + "means \"within N ms\", fake the clock and assert the state before and after advancing it.",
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
  });

  it("no test walks a folder that also holds build output or installed packages", () => {
    expect(OUTPUTS, "the output folders judged against").toEqual(expect.arrayContaining(["node_modules", "mcp/node_modules", "src-tauri/target"]));
    const walks = WALKERS.flatMap((path) => {
      const text = read(path);
      return MAY_WALK.test(text) ? walksIn(parse(path, text)) : [];
    });
    expect(walks.length, "walks found").toBeGreaterThan(80);
    const over = walks.filter((walk) => verdictOn(walk, OUTPUTS) === "over output");
    expect(
      listed(over),
      "This walk also lists build output or installed packages (over 130,000 entries under src-tauri), so it is slow "
      + "where the app was built and may answer differently there. Ask Git for the files: "
      + "repositoryFiles(\"src-tauri\") from tests/helpers/repository-files.ts.",
    ).toEqual([]);
    const { grown } = ratchet(walks.filter((walk) => verdictOn(walk, OUTPUTS) === "untold"), KNOWN_UNTOLD);
    expect(
      grown,
      "The source does not say which folder this walk starts at. Write the folder where the walk is called, or ask Git "
      + "for the files with repositoryFiles(folder) from tests/helpers/repository-files.ts.",
    ).toEqual([]);
  });

  const sweepsOfTheRepository = (path: string, text: string) =>
    MAY_WALK.test(text) ? walksIn(parse(path, text)).filter(({ folders }) => folders?.some((folder) => !folder.startsWith("/")) ?? true) : [];

  it("no unit test beside the code sweeps the repository", () => {
    const beside = TEST_FILES.filter((path) => path.startsWith("src/"));
    expect(beside.length, "unit tests read").toBeGreaterThan(1000);
    expect(
      listed(beside.flatMap((path) => sweepsOfTheRepository(path, read(path)))),
      "A rule over many files belongs under tests/contract/, which every change runs. Beside the code only its own changes would run it.",
    ).toEqual([]);
  });

  it("probe: a sweep beside the code is told from a fixture folder and a temporary one", () => {
    const at = "src/shared/lib/probe.test.ts";
    for (const text of [
      "readdirSync(join(process.cwd(), 'src'), { recursive: true });",
      "const ROOT = join(import.meta.dirname, '..', '..', '..'); function files(dir: string): string[] { return readdirSync(dir).flatMap((n) => files(join(dir, n))); } files(join(ROOT, 'src'));",
      "globSync('docs/**/*.md');",
      "export function walk(d: string): string[] { return readdirSync(d).flatMap((n) => walk(join(d, n))); }",
    ]) expect(sweepsOfTheRepository(at, text), text).toHaveLength(1);
    for (const text of [
      "readdirSync(join(FIXTURES, 'workflows')).map(String);",
      "const root = mkdtempSync(join(tmpdir(), 'x-')); readdirSync(root, { recursive: true });",
    ]) expect(sweepsOfTheRepository(at, text), text).toEqual([]);
  });

  it("probe: a walk over output is told from one beside it, however it is written", () => {
    const outputs = ["node_modules", "mcp/node_modules", "src-tauri/target"];
    const at = "tests/contract/area/probe.contract.test.ts";
    const judged = (text: string) => walksIn(parse(at, text)).map((walk) => verdictOn(walk, outputs));
    const over = [
      // The two walks that listed src-tauri/target until this rule: a list of roots, and one shared walker.
      "const ROOT = process.cwd(); function filesUnder(dir: string): string[] { return readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? filesUnder(`${dir}/${e.name}`) : [e.name]); } ['src', 'src-tauri', 'tests'].flatMap(filesUnder);",
      "const SKIP = new Set(['node_modules', 'target']); const walk = (dir: string): string[] => readdirSync(dir).filter((n) => !SKIP.has(n)).flatMap((n) => statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [n]); for (const root of ['src-tauri', 'scripts']) walk(join(process.cwd(), root));",
      "readdirSync('mcp', { recursive: true });",
      "readdirSync(join(__dirname, '..', '..', '..'), { recursive: true, encoding: 'utf8' });",
      "const ROOT = fileURLToPath(new URL('../../..', import.meta.url)); await readdir(path.join(ROOT, 'src-tauri'), { recursive: true });",
      "const REPO = resolve(import.meta.dirname, '../../..'); const at = (p: string) => join(REPO, p); readdirSync(at('src-tauri'), { recursive: true });",
      "readdirSync('src-tauri/target/debug', { recursive: true });",
      "globSync('**/*.rs');",
      "globSync('**/*.rs', { cwd: 'src-tauri', exclude: ['target/**'] });",
      "globSync(['src/**/*.ts', 'src-tauri/**/*.rs']);",
      "const stack = [process.cwd()]; function scan() { while (stack.length) { const dir = stack.pop()!; for (const n of readdirSync(dir)) stack.push(join(dir, n)); } }",
      "const ROOTS: ReadonlyArray<readonly [string, RegExp]> = [['src', /a/], ['mcp', /b/]]; function walk(d: string, r: RegExp): string[] { return readdirSync(d).flatMap((n) => walk(join(d, n), r)); } ROOTS.flatMap(([root, r]) => walk(root, r));",
    ];
    for (const text of over) expect(judged(text), text).toEqual(["over output"]);
    const clear = [
      "readdirSync('src-tauri/src', { recursive: true });",
      "readdirSync(join(process.cwd(), 'mcp/src'), { recursive: true });",
      "const root = mkdtempSync(join(tmpdir(), 'x-')); readdirSync(root, { recursive: true });",
      "for (const crate of readdirSync('src-tauri/crates')) readdirSync(join('src-tauri/crates', crate, 'src'), { recursive: true });",
      "globSync('src/**/*.tsx');",
      "function walk(d: string): string[] { return readdirSync(d).flatMap((n) => walk(join(d, n))); } walk('src'); walk('docs/features');",
    ];
    for (const text of clear) expect(new Set(judged(text)), text).toEqual(new Set(["clear"]));
    const untold = [
      "export function walk(d: string): string[] { return readdirSync(d).flatMap((n) => walk(join(d, n))); }",
      "for (const name of readdirSync('.')) readdirSync(name, { recursive: true });",
      "readdirSync(join('src-tauri', process.env.PART!), { recursive: true });",
    ];
    for (const text of untold) expect(judged(text), text).toEqual(["untold"]);
    // One folder listed once is no walk, whatever it holds.
    expect(judged("readdirSync('src-tauri'); readdirSync('.', { withFileTypes: true }); globSync('*.json');")).toEqual(["clear"]);
  });

  it("probe: each planted shape comes back red, and its load-safe form does not", () => {
    const at = "src/probe.test.ts";
    const red = {
      wall: [
        "const started = performance.now(); work(); expect(performance.now() - started).toBeLessThan(50);",
        "const t0 = Date.now(); await run(); const ms = Date.now() - t0;",
        "const deadline = Date.now() + 100; while (deadline - Date.now() > 0) spin();",
        "const deadline = Date.now() + 100; while (Date.now() < deadline) spin();",
        "const started = new Date(); await run(); const ms = new Date().getTime() - started.getTime();",
        "const a = performance.now(); work(); const b = performance.now(); expect(b - a).toBeLessThan(5);",
        "const t = process.hrtime.bigint();",
        "const elapsed = startWorkClock();",
      ],
      sleep: [
        "await new Promise((resolve) => setTimeout(resolve, 200));",
        "await new Promise((r) => { setTimeout(r, 1_000); });",
        "await new Promise(function (done) { window.setTimeout(done, 5); });",
        "await new Promise((resolve) => setTimeout(resolve, ms));",
        "await new Promise((resolve) => setTimeout(() => resolve(), 100));",
        "import { setTimeout as sleep } from 'node:timers/promises'; await sleep(100);",
        "import * as timers from 'node:timers/promises'; await timers.setTimeout(100);",
        // A fake clock in a sibling case leaves this one on the real clock.
        "it('fakes', () => { vi.useFakeTimers(); }); it('sleeps', async () => { await new Promise((r) => setTimeout(r, 20)); });",
        // Faking only `Date` leaves `setTimeout` real.
        "vi.useFakeTimers({ toFake: ['Date'] }); await new Promise((r) => setTimeout(r, 20));",
      ],
      wait: [
        "await waitFor(() => expect(x).toBe(1), { timeout: 2000 });",
        "await vi.waitFor(() => expect(x).toBe(1), { timeout: 2_000, interval: 10 });",
        "await screen.findByRole('button', { name: 'Go' }, { timeout: 500 });",
        "await within(list).findAllByText('row', {}, { timeout: 500 });",
        "await expect.poll(() => x, { timeout: 100 }).toBe(1);",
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
    for (const text of red.wait) expect(ownWaitLimits(at, text), text).toHaveLength(1);
    for (const text of red.timeout) expect(ownTimeouts(at, text), text).toHaveLength(1);

    const green = [
      // A fixture timestamp and a frame stamp are offsets, not elapsed time.
      "const at = Date.now() - 3 * 60 * 60 * 1000; const stamp = performance.now() - 4; vi.setSystemTime(Date.now() + HOUR_MS);",
      // A macrotask yield waits for no time.
      "await new Promise((resolve) => setTimeout(resolve, 0));",
      // A condition wait carries its own option, which is not the case's limit.
      "await waitFor(() => expect(x).toBe(1)); it('runs', async () => { await vi.advanceTimersByTimeAsync(1000); });",
      "it('runs', () => {}); describe('suite', () => {}); beforeEach(() => {});",
      "await new Promise((resolve) => setTimeout(() => resolve(), 0));",
      // Two fixture dates, and a stored stamp compared with the clock, are not elapsed time.
      "const days = new Date('2026-01-02').getTime() - new Date('2026-01-01').getTime(); expect(stamp).toBeLessThan(Date.now());",
      // A hold an abort ends stands in for a peer that never answers.
      "import { setTimeout as delay } from 'node:timers/promises'; await delay(60_000, undefined, { signal });",
      // A fake clock in the case itself, its suite's setup hook, or the file.
      "it('fakes', async () => { vi.useFakeTimers(); await new Promise((r) => setTimeout(r, 20)); });",
      "describe('s', () => { beforeEach(() => vi.useFakeTimers()); it('x', async () => { await new Promise((r) => setTimeout(r, 20)); }); });",
      "test('x', async (t) => { t.mock.timers.enable({ apis: ['setTimeout'] }); await new Promise((r) => setTimeout(r, 20)); });",
      // A condition wait without its own limit, and an option that is not one.
      "await screen.findByRole('button', { name: 'Go' }); await waitFor(() => expect(x).toBe(1), { interval: 5 });",
    ];
    for (const text of green) {
      expect([...wallClockReadings(at, text), ...realSleeps(at, text), ...ownWaitLimits(at, text), ...ownTimeouts(at, text)], text).toEqual([]);
    }
    // A file that fakes the clock advances it instead of waiting on it.
    expect(realSleeps(at, "vi.useFakeTimers(); const after = new Promise((resolve) => setTimeout(resolve, 20));")).toEqual([]);
  });
});
