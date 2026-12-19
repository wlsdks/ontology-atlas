import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * One press of Escape closes one thing because one module hears it for the whole window
 * (`src/shared/lib/overlays/escape-layers.ts`). A second listener on the window or the document
 * hears the same press whatever the first one did with it, so none may answer Escape.
 */
const ROOT = process.cwd();
const OWNER = 'src/shared/lib/overlays/escape-layers.ts';
const WHOLE_PAGE = /(^|[.!?])(window|document|ownerDocument|defaultView|globalThis|self|body|documentElement)$/;
const KEY_EVENT = /^key(down|up|press)$/;
const ESCAPE_KEY_CODE = '27';

interface Found {
  /** Key listeners on the whole page, and shortcut combinations, that were read. */
  subjects: number;
  offenders: string[];
}

function sourceFiles(dir: string): string[] {
  return readdirSync(path.join(ROOT, dir), { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name) && !/\.(test|spec|d)\.tsx?$/.test(name))
    .map((name) => `${dir}/${name.split(path.sep).join('/')}`);
}

/** What `name` is bound to nearest to `from`: a function or a constant of the same file. */
function declarationOf(name: string, from: ts.Node): ts.Node | null {
  for (let scope: ts.Node | undefined = from.parent; scope; scope = scope.parent) {
    if (!ts.isBlock(scope) && !ts.isSourceFile(scope)) continue;
    for (const statement of scope.statements) {
      if (ts.isFunctionDeclaration(statement) && statement.name?.text === name) return statement;
      if (!ts.isVariableStatement(statement)) continue;
      const declared = statement.declarationList.declarations.find((one) => ts.isIdentifier(one.name) && one.name.text === name);
      if (declared?.initializer) return declared.initializer;
    }
  }
  return null;
}

/** Whether running `node` reads the Escape key, through the functions of the file it calls too. */
function readsEscape(node: ts.Node, seen = new Set<ts.Node>()): boolean {
  if (seen.has(node)) return false;
  seen.add(node);
  if (ts.isStringLiteralLike(node) && /^esc(ape)?$/i.test(node.text)) return true;
  if (ts.isBinaryExpression(node) && /\.(keyCode|which)$/.test(node.left.getText()) && node.right.getText() === ESCAPE_KEY_CODE) return true;
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
    // A helper of another file says what it reads by its name (`isEscapeInsidePanel`).
    if (/escape/i.test(node.expression.text)) return true;
    const called = declarationOf(node.expression.text, node);
    if (called && readsEscape(called, seen)) return true;
  }
  return ts.forEachChild(node, (child) => readsEscape(child, seen) || undefined) ?? false;
}

function escapeListenersIn(file: string, text: string): Found {
  const found: Found = { subjects: 0, offenders: [] };
  if (!/addEventListener|combo:/.test(text)) return found;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const judge = (at: ts.Node, read: ts.Node) => {
    found.subjects += 1;
    if (readsEscape(read)) found.offenders.push(`${file}:${source.getLineAndCharacterOfPosition(at.getStart()).line + 1}`);
  };
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const [type, listener] = node.arguments;
      const add = ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'addEventListener' ? node.expression : null;
      const onPage = add ? WHOLE_PAGE.test(add.expression.getText()) : ts.isIdentifier(node.expression) && node.expression.text === 'addEventListener';
      if (onPage && listener && type && ts.isStringLiteralLike(type) && KEY_EVENT.test(type.text)) {
        judge(node, ts.isIdentifier(listener) ? declarationOf(listener.text, node) ?? listener : listener);
      }
    }
    // `useTypingShortcuts` listens on the window as well.
    if (ts.isPropertyAssignment(node) && node.name.getText() === 'combo') judge(node, node.initializer);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe('Escape is heard in one place', () => {
  const files = sourceFiles('src').filter((file) => file !== OWNER);
  const census = files.map((file) => escapeListenersIn(file, readFileSync(path.join(ROOT, file), 'utf8')));

  it('reads the real listeners', () => {
    expect(files.length, 'the walker found too few source files').toBeGreaterThan(300);
    expect(census.reduce((sum, one) => sum + one.subjects, 0), 'no key listener was found; the detector is idle').toBeGreaterThan(15);
  });

  it('no other listener on the window or the document answers Escape', () => {
    expect(
      census.flatMap((one) => one.offenders),
      'One press would close this and something else. Use useEscapeLayer for what opens over a screen, or useScreenEscape for ' +
        `what the screen itself does (${OWNER}); a control cancelling something of its own uses its own onKeyDown`,
    ).toEqual([]);
  });

  it.each([
    ['an inline listener', `window.addEventListener("keydown", (event) => { if (event.key === "Escape") close(); });`],
    ['a named listener in an effect', `function useIt() { useEffect(() => { const onKey = (e) => { if (e.key !== 'Escape') return; close(); }; document.addEventListener('keydown', onKey, true); }, []); }`],
    ['a listener that hands the event on', `const answer = useEffectEvent((e) => { if (e.key === 'Escape') close(); }); const onKey = (e) => answer(e); window.addEventListener('keydown', onKey);`],
    ['a helper named for the key', `node.ownerDocument.addEventListener('keyup', (e) => { if (isEscapePress(e)) close(); });`],
    ['the key by its number', `window.addEventListener('keydown', (e) => { if (e.keyCode === 27) close(); });`],
    ['a shortcut', `useTypingShortcuts([{ combo: { key: 'Escape' }, onFire: close }]);`],
  ])('refuses %s', (_name, code) => {
    expect(escapeListenersIn('probe.tsx', code).offenders).toEqual(['probe.tsx:1']);
  });

  it.each([
    ['a listener for another key, beside a control that cancels', `const onKey = (e) => { if (e.key === 'Tab') trap(e); }; window.addEventListener('keydown', onKey); const field = (e) => { if (e.key === 'Escape') undo(); };`],
    ['a listener on one element', `list.addEventListener('keydown', (e) => { if (e.key === 'Escape') fold(); });`],
  ])('allows %s', (_name, code) => {
    expect(escapeListenersIn('probe.tsx', code).offenders).toEqual([]);
  });
});
