import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { expect, it } from 'vitest';

/**
 * The units of `src/shared` import one another in one order. ESLint holds the order of the layers and
 * nothing inside the lowest one, where seven units had come to need each other: none could be tested,
 * moved or removed alone. A unit is a folder or a file right below `src/shared/lib` or `src/shared/ui`,
 * or another folder of `src/shared`; a type import costs nothing at run time and does not count.
 */

const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'src/shared'], { encoding: 'utf8' })
  .split('\n')
  .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && existsSync(file));

function unitOf(file: string): string {
  const [, , area, unit] = file.split('/');
  return area === 'lib' || area === 'ui' ? `${area}/${unit!.replace(/\.tsx?$/, '')}` : area!;
}

function resolved(from: string, specifier: string): string | null {
  const base = specifier.startsWith('@/') ? `src/${specifier.slice(2)}` : specifier.startsWith('.') ? path.join(path.dirname(from), specifier) : null;
  if (base === null || !base.startsWith('src/shared/')) return null;
  return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((file) => existsSync(file) && statSync(file).isFile()) ?? null;
}

/** Every module a file loads when it runs, a dynamic import included. */
function loadedBy(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, false);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      const named = clause?.namedBindings;
      const onlyTypes = named !== undefined && ts.isNamedImports(named) && !clause?.name && named.elements.every((one) => one.isTypeOnly);
      if (clause?.phaseModifier !== ts.SyntaxKind.TypeKeyword && !onlyTypes) found.push(node.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!node.isTypeOnly) found.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [asked] = node.arguments;
      if (asked && ts.isStringLiteral(asked)) found.push(asked.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** Unit to unit, with one file that makes the edge. */
function edgesBetweenUnits(): Map<string, Map<string, string>> {
  const edges = new Map<string, Map<string, string>>();
  for (const file of files) {
    const from = unitOf(file);
    const out = edges.get(from) ?? new Map<string, string>();
    edges.set(from, out);
    for (const specifier of loadedBy(file)) {
      const target = resolved(file, specifier);
      if (target && unitOf(target) !== from && !out.has(unitOf(target))) out.set(unitOf(target), file);
    }
  }
  return edges;
}

/** The first way back to a unit, as the edges to look at; `null` when there is none. */
function firstCycle(edges: Map<string, Map<string, string>>): string[] | null {
  const done = new Set<string>();
  const trail: string[] = [];
  const walk = (unit: string): string[] | null => {
    if (done.has(unit)) return null;
    if (trail.includes(unit)) {
      const round = [...trail.slice(trail.indexOf(unit)), unit];
      return round.slice(1).map((to, index) => `${round[index]} → ${to} (${edges.get(round[index]!)?.get(to)})`);
    }
    trail.push(unit);
    for (const next of edges.get(unit)?.keys() ?? []) {
      const found = walk(next);
      if (found) return found;
    }
    trail.pop();
    done.add(unit);
    return null;
  };
  for (const unit of edges.keys()) {
    const found = walk(unit);
    if (found) return found;
  }
  return null;
}

it('no unit of src/shared needs one that needs it back', () => {
  const edges = edgesBetweenUnits();
  expect(edges.size, 'the units were not found').toBeGreaterThan(40);
  expect(firstCycle(edges), 'move what both need into the lower unit, or the file to the unit that uses it').toBeNull();
});
