import ts from 'typescript';

import { evaluatedText, titleRoot } from '../source-language/test-titles.mjs';

const CASE_ROOTS = new Set(['it', 'test']);
const NOT_A_CASE = /\.(?:describe|step|skip|todo|fixme)\b/;
const CLOSERS = new Set([ts.SyntaxKind.CloseParenToken, ts.SyntaxKind.CloseBraceToken, ts.SyntaxKind.CloseBracketToken]);

/** A node's tokens without comments, layout and trailing commas, so reformatting is no change. */
function tokens(node, sourceFile, out = []) {
  const children = node.getChildren(sourceFile);
  if (children.length === 0) {
    const text = node.getText(sourceFile);
    if (text === '') return out;
    if (CLOSERS.has(node.kind) && out.at(-1) === ',') out.pop();
    out.push(text);
    return out;
  }
  for (const child of children) if (child.kind < ts.SyntaxKind.FirstJSDocNode || child.kind > ts.SyntaxKind.LastJSDocNode) tokens(child, sourceFile, out);
  return out;
}

/** A pattern for the names a title becomes: `%s`, `$column` and `${value}` may hold anything. */
function titlePattern(title) {
  return title.split(/\$\{[^}]*\}|\$[\w.]+|%[a-zA-Z#%$]/).map((part) => part.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('.*');
}

/**
 * The `it` and `test` calls of a test file: title, lines, and `body`, everything the case runs
 * (an `each` table and the options too) without its title, so renaming a test is no change.
 */
export function testCases(path, source) {
  const jsx = /x$/.test(path);
  const sourceFile = ts.createSourceFile(jsx ? 'source.tsx' : 'source.ts', source, ts.ScriptTarget.Latest, true, jsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const lineOf = (position) => sourceFile.getLineAndCharacterOfPosition(position).line + 1;
  const found = [];
  const visit = (node) => {
    if (ts.isCallExpression(node) && node.arguments.length > 1 && CASE_ROOTS.has(titleRoot(node.expression))
      && !NOT_A_CASE.test(node.expression.getText(sourceFile).replace(/\([\s\S]*$/, ''))) {
      const [title, ...rest] = node.arguments;
      const text = evaluatedText(title, sourceFile);
      found.push({
        title: text ?? title.getText(sourceFile),
        pattern: text === null ? '.*' : titlePattern(text),
        line: lineOf(node.getStart(sourceFile)),
        endLine: lineOf(node.getEnd()),
        body: [node.expression, ...rest].map((part) => tokens(part, sourceFile).join(' ')).join(' , '),
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

/** Measured on 23 new-looking tests of 30 fixes: rewritten ones shared 0.84 or more, others 0.70 or less. */
const SAME_CASE = 0.8;

/** How much of two bodies' tokens agree, 0 to 1, whatever their order. */
function likeness(left, right) {
  const [a, b] = [left.split(' '), right.split(' ')];
  const counts = new Map();
  for (const token of a) counts.set(token, (counts.get(token) ?? 0) + 1);
  let shared = 0;
  for (const token of b) {
    const count = counts.get(token) ?? 0;
    if (count > 0) shared += 1;
    counts.set(token, count - 1);
  }
  return (2 * shared) / (a.length + b.length);
}

/**
 * The cases of `source` whose body is in none of `oldFiles` (`[{ path, source }]`). Each is `isNew`
 * unless the old files hold a case of its title, or one now gone that it is a rewrite of.
 */
export function changedCases(path, source, oldFiles) {
  const old = oldFiles.flatMap((file) => testCases(file.path, file.source));
  const now = testCases(path, source);
  const bodies = new Set(old.map((test) => test.body));
  const titles = new Set(now.map((test) => test.title));
  const gone = old.filter((test) => !titles.has(test.title));
  const isKnown = (test) => old.some((other) => other.title === test.title) || gone.some((other) => likeness(other.body, test.body) >= SAME_CASE);
  return now
    .filter((test) => !bodies.has(test.body))
    .map((test) => ({ title: test.title, pattern: test.pattern, line: test.line, endLine: test.endLine, isNew: !isKnown(test) }));
}
