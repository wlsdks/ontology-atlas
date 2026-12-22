import path from "node:path";

import ts from "typescript";

/**
 * Finds, in a test's source, a walk through every folder under one that also holds build output or
 * installed packages. `readdirSync(folder, { recursive: true })`, a function that lists a folder and
 * calls itself, a loop over a stack of folders, and a glob are walks. The folder each one starts at is
 * worked out from the source, so the verdict is the same on a clean checkout and on a built one.
 */

export interface Walk {
  path: string;
  line: number;
  text: string;
  /** The folders it may start at, from the repository root (`""`); null when the source does not say. */
  folders: string[] | null;
}

type Fn = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration;
const isFn = (node: ts.Node): node is Fn =>
  ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node) || ts.isMethodDeclaration(node);

const LISTS = /^(?:readdirSync|readdir|opendirSync|opendir)$/;
const GLOBS = /^(?:globSync|glob)$/;
const JOINS = /^(?:join|resolve|normalize)$/;
const EACH = /^(?:map|flatMap|forEach|filter|some|every|reduce)$/;
/** Only a text that could hold a walk need be parsed. */
export const MAY_WALK = /readdir|opendir|glob/;
/** A path outside the repository, such as a temporary folder: nothing there is this gate's business. */
const ELSEWHERE = "/";
/** A part of a path the source does not say, such as the name of each entry of a folder. */
const ANY = "*";

const calledName = (call: ts.CallExpression) =>
  ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : ts.isIdentifier(call.expression) ? call.expression.text : "";

const bare = (node: ts.Expression): ts.Expression =>
  ts.isAsExpression(node) || ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node) || ts.isSatisfiesExpression(node) || ts.isAwaitExpression(node)
    ? bare(node.expression)
    : node;

function within(node: ts.Node, ancestor: ts.Node): boolean {
  for (let at: ts.Node | undefined = node; at; at = at.parent) if (at === ancestor) return true;
  return false;
}

function joined(parts: string[]): string {
  const result = path.posix.normalize(parts.filter((part) => part !== "").join("/") || ".").replace(/\/+$/, "");
  if (result === ".") return "";
  return result === "" || result.startsWith("..") || path.posix.isAbsolute(result) ? ELSEWHERE : result;
}

const combinations = (lists: string[][]): string[][] =>
  lists.reduce<string[][]>((all, list) => all.flatMap((head) => list.map((each) => [...head, each])), [[]]);

class Source {
  readonly #file: ts.SourceFile;
  readonly #calls: ts.CallExpression[] = [];
  readonly #names = new Map<string, ts.Identifier[]>();
  readonly #resolving = new Set<ts.Node>();

  constructor(file: ts.SourceFile) {
    this.#file = file;
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node)) this.#calls.push(node);
      if (ts.isIdentifier(node)) this.#names.set(node.text, [...(this.#names.get(node.text) ?? []), node]);
      ts.forEachChild(node, visit);
    };
    visit(file);
  }

  walks(): Walk[] {
    return this.#calls.flatMap((call) => {
      const name = calledName(call);
      if (GLOBS.test(name)) return [this.#walk(call, this.#globFolders(call))];
      if (!LISTS.test(name) || !call.arguments[0]) return [];
      const options = call.arguments[1];
      const wholeTree = options && ts.isObjectLiteralExpression(options)
        && options.properties.some((each) => ts.isPropertyAssignment(each) && each.name.getText(this.#file) === "recursive" && each.initializer.kind === ts.SyntaxKind.TrueKeyword);
      const walker = wholeTree ? null : this.#walkerAround(call);
      if (!wholeTree && !walker) return [];
      return [this.#walk(call, this.#values(call.arguments[0], walker))];
    });
  }

  #walk(call: ts.CallExpression, folders: string[] | null): Walk {
    return {
      path: this.#file.fileName,
      line: this.#file.getLineAndCharacterOfPosition(call.getStart(this.#file)).line + 1,
      text: call.getText(this.#file).replace(/\s+/g, " ").slice(0, 100),
      folders: folders && [...new Set(folders)].sort(),
    };
  }

  /** A pattern's own leading folders, under `cwd` when the call names one. */
  #globFolders(call: ts.CallExpression): string[] | null {
    const [pattern, options] = call.arguments;
    if (!pattern) return null;
    const cwd = options && ts.isObjectLiteralExpression(options)
      ? options.properties.find((each) => each.name?.getText(this.#file) === "cwd")
      : undefined;
    const bases = !cwd ? [""]
      : ts.isPropertyAssignment(cwd) ? this.#values(cwd.initializer, null)
        : ts.isShorthandPropertyAssignment(cwd) ? this.#values(cwd.name, null) : null;
    const patterns = this.#elements(pattern) ?? this.#values(pattern, null);
    if (!bases || !patterns) return bases?.every((base) => base === ELSEWHERE) ? bases : null;
    return patterns
      // Only `**` descends; `docs/*.md` lists one folder.
      .filter((each) => each.includes("**"))
      .flatMap((each) => bases.map((base) => (base === ELSEWHERE ? ELSEWHERE : joined([base, each.split("/").slice(0, each.split("/").findIndex((part) => /[*?{[]/.test(part))).join("/")]))));
  }

  /** The function that lists a folder and calls itself, or the loop that takes folders off a stack. */
  #walkerAround(call: ts.CallExpression): Fn | null {
    for (let at: ts.Node | undefined = call.parent; at; at = at.parent) {
      if (!isFn(at)) continue;
      const name = this.#nameOf(at);
      if (name && this.#calls.some((each) => within(each, at!) && calledName(each) === name)) return at;
    }
    const folder = bare(call.arguments[0]!);
    const declared = ts.isIdentifier(folder) ? this.#declaration(folder) : undefined;
    const taken = declared && ts.isVariableDeclaration(declared) && declared.initializer ? bare(declared.initializer) : folder;
    if (!ts.isCallExpression(taken) || !/^(?:pop|shift)$/.test(calledName(taken))) return null;
    for (let at: ts.Node | undefined = call.parent; at; at = at.parent) if (isFn(at)) return at;
    return null;
  }

  #nameOf(fn: Fn): string | null {
    if (fn.name && ts.isIdentifier(fn.name)) return fn.name.text;
    return ts.isVariableDeclaration(fn.parent) && ts.isIdentifier(fn.parent.name) ? fn.parent.name.text : null;
  }

  /** What declares the name `use` stands for: the nearest parameter, variable or function around it. */
  #declaration(use: ts.Identifier): ts.Node | undefined {
    const candidates = (this.#names.get(use.text) ?? []).flatMap((each) => {
      const holder = each.parent;
      const declares = (ts.isParameter(holder) || ts.isVariableDeclaration(holder) || ts.isBindingElement(holder) || ts.isFunctionDeclaration(holder)) && holder.name === each;
      if (!declares) return [];
      let scope: ts.Node = holder.parent;
      while (!isFn(scope) && !ts.isBlock(scope) && !ts.isSourceFile(scope) && !ts.isForOfStatement(scope)) scope = scope.parent;
      return within(use, scope) ? [{ holder, start: scope.getStart(this.#file), end: scope.end }] : [];
    });
    return candidates.sort((a, b) => a.end - a.start - (b.end - b.start))[0]?.holder;
  }

  /** The members of an array the source writes out. */
  #elements(node: ts.Expression): string[] | null {
    const members = this.#members(node);
    const values = members?.map((each) => this.#values(each, null));
    return values && !values.includes(null) ? values.flatMap((each) => each!) : null;
  }

  #members(node: ts.Expression): ts.Expression[] | null {
    const written = bare(node);
    if (ts.isArrayLiteralExpression(written)) {
      const all = written.elements.map((each) => (ts.isSpreadElement(each) ? this.#members(each.expression) : [each]));
      return all.includes(null) ? null : all.flatMap((each) => each!);
    }
    if (!ts.isIdentifier(written)) return null;
    const declared = this.#declaration(written);
    return declared && ts.isVariableDeclaration(declared) && declared.initializer ? this.#members(declared.initializer) : null;
  }

  /**
   * Every value `node` may hold, or null. `walker` is the function being judged: the calls it makes to
   * itself only go deeper, so they say nothing of where it starts.
   */
  #values(node: ts.Expression, walker: Fn | null): string[] | null {
    const at = bare(node);
    if (this.#resolving.has(at)) return null;
    this.#resolving.add(at);
    try {
      return this.#resolve(at, walker);
    } finally {
      this.#resolving.delete(at);
    }
  }

  #resolve(node: ts.Expression, walker: Fn | null): string[] | null {
    const text = node.getText(this.#file);
    const here = path.posix.dirname(this.#file.fileName);
    if (ts.isStringLiteralLike(node)) return [node.text];
    if (/^(?:__dirname|import\.meta\.dirname)$/.test(text)) return [here];
    if (/^import\.meta\.url$|^import\.meta\.filename$|^__filename$/.test(text)) return [this.#file.fileName];
    if (ts.isConditionalExpression(node)) return this.#all([node.whenTrue, node.whenFalse], walker)?.flat() ?? null;
    if (ts.isPropertyAccessExpression(node) && /^(?:pathname|href)$/.test(node.name.text)) return this.#values(node.expression, walker);
    if (ts.isNewExpression(node) && node.expression.getText(this.#file) === "URL") {
      const [to, base] = node.arguments ?? [];
      if (!to || base?.getText(this.#file) !== "import.meta.url") return null;
      return this.#values(to, walker)?.map((each) => joined([here, each])) ?? null;
    }
    if (ts.isTemplateExpression(node)) {
      const parts = node.templateSpans.map((span) => this.#values(span.expression, walker) ?? [ANY]);
      return combinations(parts).map((chosen) => node.head.text + node.templateSpans.map((span, i) => chosen[i] + span.literal.text).join(""));
    }
    if (ts.isCallExpression(node)) return this.#callValues(node, walker);
    if (!ts.isIdentifier(node)) return null;
    const declared = this.#declaration(node);
    if (!declared) return null;
    if (ts.isVariableDeclaration(declared)) {
      if (declared.initializer) return this.#values(declared.initializer, walker);
      const loop = declared.parent.parent;
      return ts.isForOfStatement(loop) ? this.#elements(loop.expression) : null;
    }
    if (ts.isParameter(declared)) return this.#parameterValues(declared, walker);
    return ts.isBindingElement(declared) ? this.#tupleValues(declared) : null;
  }

  #all(nodes: ts.Expression[], walker: Fn | null): string[][] | null {
    const values = nodes.map((each) => this.#values(each, walker));
    return values.includes(null) ? null : values.map((each) => each!);
  }

  #callValues(call: ts.CallExpression, walker: Fn | null): string[] | null {
    const name = calledName(call);
    const text = call.getText(this.#file);
    if (text === "process.cwd()") return [""];
    if (/^(?:mkdtempSync|mkdtemp|tmpdir|homedir)$/.test(name)) return [ELSEWHERE];
    if (/^(?:fileURLToPath|realpathSync|realpath)$/.test(name) && call.arguments[0]) return this.#values(call.arguments[0], walker);
    if (name === "dirname" && call.arguments[0]) {
      return this.#values(call.arguments[0], walker)?.map((each) => (each === ELSEWHERE ? each : joined([path.posix.dirname(each)]))) ?? null;
    }
    if (/^(?:pop|shift)$/.test(name) && ts.isPropertyAccessExpression(call.expression)) return this.#elements(call.expression.expression);
    if (!JOINS.test(name)) return this.#returned(call, walker);
    const first = call.arguments[0] && this.#values(call.arguments[0], walker);
    if (first?.every((each) => each === ELSEWHERE)) return [ELSEWHERE];
    if (!first) return null;
    const parts = [first, ...call.arguments.slice(1).map((each) => this.#values(each, walker) ?? [ANY])];
    return combinations(parts).map((chosen) => (chosen[0] === ELSEWHERE ? ELSEWHERE : joined(chosen)));
  }

  /** What a function of this file that only returns one expression gives, such as `const at = (p) => join(ROOT, p)`. */
  #returned(call: ts.CallExpression, walker: Fn | null): string[] | null {
    if (!ts.isIdentifier(call.expression)) return null;
    const declared = this.#declaration(call.expression);
    const fn = declared && ts.isVariableDeclaration(declared) && declared.initializer ? bare(declared.initializer) : declared;
    if (!fn || !isFn(fn) || !fn.body) return null;
    if (!ts.isBlock(fn.body)) return this.#values(fn.body, walker);
    const returns = fn.body.statements.filter(ts.isReturnStatement);
    return returns.length === 1 && returns[0]!.expression ? this.#values(returns[0]!.expression, walker) : null;
  }

  /** What the calls of a function hand to one of its parameters, `[...].flatMap(walk)` included. */
  #parameterValues(parameter: ts.ParameterDeclaration, walker: Fn | null): string[] | null {
    const fn = parameter.parent;
    if (!isFn(fn)) return null;
    const index = fn.parameters.indexOf(parameter);
    const given: (string[] | null)[] = [];
    const name = this.#nameOf(fn);
    for (const call of this.#calls) {
      if (walker && within(call, walker) && walker === fn) continue;
      if (name && ts.isIdentifier(call.expression) && call.expression.text === name) {
        const argument = call.arguments[index];
        given.push(argument ? this.#values(argument, null) : parameter.initializer ? this.#values(parameter.initializer, null) : null);
      }
      const handed = call.arguments[0] && bare(call.arguments[0]);
      const isHanded = handed === fn || (handed && name && ts.isIdentifier(handed) && handed.text === name);
      if (index === 0 && isHanded && ts.isPropertyAccessExpression(call.expression) && EACH.test(call.expression.name.text)) given.push(this.#elements(call.expression.expression));
    }
    if (given.length === 0 && parameter.initializer) return this.#values(parameter.initializer, null);
    return given.length === 0 || given.includes(null) ? null : given.flatMap((each) => each!);
  }

  /** `[folder, pattern]` taken from a list of pairs the source writes out. */
  #tupleValues(element: ts.BindingElement): string[] | null {
    const pattern = element.parent;
    if (!ts.isArrayBindingPattern(pattern)) return null;
    const position = pattern.elements.indexOf(element);
    const holder = pattern.parent;
    let list: ts.Expression | undefined;
    if (ts.isVariableDeclaration(holder) && ts.isForOfStatement(holder.parent.parent)) list = holder.parent.parent.expression;
    if (ts.isParameter(holder) && ts.isCallExpression(holder.parent.parent) && ts.isPropertyAccessExpression(holder.parent.parent.expression)) list = holder.parent.parent.expression.expression;
    const values = list && this.#members(list)?.map((each) => {
      const pair = bare(each);
      const value = ts.isArrayLiteralExpression(pair) ? pair.elements[position] : undefined;
      return value ? this.#values(value, null) : null;
    });
    return values && !values.includes(null) ? values.flatMap((each) => each!) : null;
  }
}

/** Every walk in one test's source. */
export function walksIn(file: ts.SourceFile): Walk[] {
  return new Source(file).walks();
}

/**
 * Whether a walk meets one of `outputs`: it starts above, at or below one. `untold` when the source
 * does not say where it starts, or leaves out the part that would tell.
 */
export function verdictOn(walk: Walk, outputs: readonly string[]): "clear" | "over output" | "untold" {
  if (!walk.folders) return "untold";
  let untold = false;
  for (const folder of walk.folders) {
    if (folder === ELSEWHERE) continue;
    const parts = folder === "" ? [] : folder.split("/");
    for (const output of outputs) {
      const other = output.split("/");
      const apart = parts.findIndex((part, i) => i < other.length && part !== other[i]);
      if (apart < 0) return "over output";
      if (parts[apart]!.includes(ANY)) untold = true;
    }
  }
  return untold ? "untold" : "clear";
}
