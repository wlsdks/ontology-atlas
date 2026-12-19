import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * A child process that reads its input to the end can wait forever beside a caller blocked in
 * `spawnSync`, so every such call goes through `scripts/lib/spawn-with-input.mjs`, which says why.
 */

const HELPER = "scripts/lib/spawn-with-input.mjs";
const BLOCKING_CALLS = ["spawnSync", "execFileSync", "execSync"];
const NAMES_A_BLOCKING_CALL = new RegExp(`\\b(?:${BLOCKING_CALLS.join("|")})\\b`);
const SCRIPT = /\.[cm]?[jt]sx?$/;
const HOOK = /^\.(?:githooks|claude\/hooks|codex\/hooks)\//;
/** A hook holds its JavaScript inside a shell string, which no parser reads. */
const BLOCKING_CALL_WITH_INPUT = new RegExp(`\\b(?:${BLOCKING_CALLS.join("|")})\\s*\\([^;]*?\\binput\\s*[:,}]`, "g");

type Callable = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction;

function lineAt(text: string, position: number): number {
  return text.slice(0, position).split("\n").length;
}

/** The last name of a callee: `spawnSync` of `childProcess.spawnSync`. */
function calledName(callee: ts.Expression): string {
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
  return ts.isIdentifier(callee) ? callee.text : "";
}

/** Whether an options expression names `input`, also through a spread, a condition or a local constant. */
function namesInput(options: ts.Node, constants: Map<string, ts.Expression>): boolean {
  if (ts.isCallExpression(options) || ts.isFunctionLike(options)) return false;
  if (ts.isIdentifier(options)) {
    const value = constants.get(options.text);
    return value !== undefined && ts.isObjectLiteralExpression(value) && namesInput(value, new Map());
  }
  if (ts.isObjectLiteralExpression(options)) {
    return options.properties.some((property) =>
      ts.isSpreadAssignment(property)
        ? namesInput(property.expression, constants)
        : property.name !== undefined && "text" in property.name && property.name.text === "input");
  }
  if (ts.isArrayLiteralExpression(options)) return false;
  return ts.forEachChild(options, (child) => namesInput(child, constants) || undefined) ?? false;
}

function functionName(node: Callable): string | undefined {
  if (node.name) return node.name.text;
  const { parent } = node;
  return (ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent)) && ts.isIdentifier(parent.name)
    ? parent.name.text
    : undefined;
}

/** The functions around `call` that hand one of their own parameters on as its options. */
function functionsForwardingOptions(call: ts.CallExpression): string[] {
  const forwarded = new Set<string>();
  for (const argument of call.arguments) {
    if (ts.isIdentifier(argument)) forwarded.add(argument.text);
    if (!ts.isObjectLiteralExpression(argument)) continue;
    for (const property of argument.properties) {
      if (ts.isSpreadAssignment(property) && ts.isIdentifier(property.expression)) forwarded.add(property.expression.text);
    }
  }
  const names: string[] = [];
  for (let node: ts.Node = call.parent; !ts.isSourceFile(node); node = node.parent) {
    if (!ts.isFunctionDeclaration(node) && !ts.isFunctionExpression(node) && !ts.isArrowFunction(node)) continue;
    const name = functionName(node);
    if (name && node.parameters.some((parameter) => ts.isIdentifier(parameter.name) && forwarded.has(parameter.name.text))) names.push(name);
  }
  return names;
}

/**
 * Lines of `text` that give a blocking child process its input: in the call itself, under another
 * local name for the call, or through a function of the file that forwards its options to one.
 * O(syntax nodes).
 */
function blockingCallsWithInput(file: string, text: string): number[] {
  if (!SCRIPT.test(file)) return [...text.matchAll(BLOCKING_CALL_WITH_INPUT)].map((match) => lineAt(text, match.index));
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const blocking = new Set(BLOCKING_CALLS);
  const constants = new Map<string, ts.Expression>();
  const calls: ts.CallExpression[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isImportSpecifier(node) && node.propertyName && blocking.has(node.propertyName.text)) blocking.add(node.name.text);
    if ((ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node)) && ts.isIdentifier(node.name) && node.initializer) {
      if (blocking.has(calledName(node.initializer))) blocking.add(node.name.text);
      if (ts.isVariableDeclaration(node)) constants.set(node.name.text, node.initializer);
    }
    if (ts.isCallExpression(node)) calls.push(node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  const forwarding = calls.filter((call) => blocking.has(calledName(call.expression))).flatMap(functionsForwardingOptions);
  for (const name of forwarding) blocking.add(name);
  return calls
    .filter((call) => blocking.has(calledName(call.expression)) && call.arguments.some((argument) => namesInput(argument, constants)))
    .map((call) => lineAt(text, call.getStart(source)));
}

const planted: [string, string, string][] = [
  ["an options object", "scripts/a.mjs", "spawnSync('sh', ['x'], { encoding: 'utf8', input: 'a' });"],
  ["a shorthand property", "scripts/a.mjs", "execFileSync('sh', [], { input });"],
  ["a quoted property", "scripts/a.mjs", "execSync('sh', { 'input': text });"],
  ["a member call", "tests/a.test.ts", "childProcess.spawnSync('sh', [], { input: 'a' as string });"],
  ["a renamed import", "scripts/a.mjs", "import { spawnSync as run } from 'node:child_process'; run('sh', [], { input });"],
  ["a default parameter", "scripts/a.mjs", "const ask = ({ spawn = spawnSync }) => spawn('git', [], { input });"],
  ["a conditional spread", "scripts/a.mjs", "spawnSync('sh', [], { ...(text ? { input: text } : {}) });"],
  ["a local constant", "scripts/a.mjs", "const options = { input: 'a' }; spawnSync('sh', [], options);"],
  ["a forwarding function", "scripts/a.mjs", "function run(args, options) { return spawnSync('sh', args, { cwd, ...options }); }\nrun([], { input: 'a' });"],
  ["a hook's inline script", ".claude/hooks/a.sh", "node -e '\nexecFileSync(\"git\", [\"x\"], { input: names });\n'"],
];

describe("a blocking child process with input", () => {
  it.each(planted)("is found in %s", (_, file, text) => {
    expect(blockingCallsWithInput(file, text)).toHaveLength(1);
  });

  it("is not seen in the helper's callers, in a call without input, or in another function's options", () => {
    const text = [
      "spawnWithInput('sh', [], { input: 'a' });",
      "spawnSync('node', [script(input)], { cwd: input, env: { input: 'a' } });",
      "createInterface({ input: child.stdout });",
    ].join("\n");
    expect(blockingCallsWithInput("scripts/a.mjs", text)).toEqual([]);
  });

  it("exists nowhere in the repository but the helper", () => {
    const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
      .split("\0")
      .filter((file) => SCRIPT.test(file) || HOOK.test(file));
    const read = files.flatMap((file) => {
      try {
        const text = readFileSync(file, "utf8");
        return NAMES_A_BLOCKING_CALL.test(text) ? [{ file, text }] : [];
      } catch {
        return []; // Deleted in the working tree and still in the index.
      }
    });
    expect(read.length, "no file that starts a child process was read").toBeGreaterThan(100);
    const self = "tests/contract/ci-gates/child-process-input.contract.test.ts";
    const found = read
      .filter(({ file }) => file !== HELPER && file !== self)
      .flatMap(({ file, text }) => blockingCallsWithInput(file, text).map((line) => `${file}:${line}`));
    expect(found, `give the input through spawnWithInput (${HELPER}): spawnSync's own can hang the caller forever`).toEqual([]);
  });
});
