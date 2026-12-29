import { readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { repositoryFiles } from '../../helpers/repository-files';

/**
 * The box of what a screen opens is written once, in `areaClass` (`docs/DESIGN-SYSTEM.md`, "Areas of a
 * screen"), so that no screen drifts to corners, lines or a ground of its own. A copy is a class text that
 * fills its room, is rounded at the sheet's scale and paints an area's ground.
 */
const SOURCE = 'src/shared/ui/surfaces/area.tsx';

/** The screens that still draw their own, to be moved. The list only shrinks: take a file out with its copy. */
const STILL_BY_HAND: readonly string[] = [
  'src/views/docs-vault/ui/DocsVaultPage.tsx',
  'src/views/library/ui/LibraryPage.tsx',
  'src/views/organization/ui/OrganizationPage.tsx',
  'src/views/teach-ai/ui/TeachPage.tsx',
  'src/views/tickets/ui/TicketsPage.tsx',
  'src/views/wiki-parts/ui/WikiParts.tsx',
];

const GROUND = /bg-\[color:var\(--color-elevated\)\]|bg-\(--terminal-ground\)|\bPAGE_GROUND\b/;
const CORNERS = /(?<![\w-])rounded-(?:(?:t|l|tl|tr|r|b|bl|br)-)?(?:panel|page)(?![\w-])|(?<![\w-])rounded-(?:t|l|tl)-card(?![\w-])/;
const FILLS = /(?<![\w-])(?:h-full|flex-1|size-full)(?![\w-])/;
/** In a grid's cell nothing says it fills: it may shrink, and it cuts what it holds. */
const FILLS_A_CELL = [/(?<![\w-])min-h-0(?![\w-])/, /(?<![\w-])overflow-(?:hidden|clip)(?![\w-])/];
/** What hangs over the page is no area: a menu, a card on a map. */
const FLOATS = /(?<![\w-])(?:absolute|fixed|shadow-\[)/;
/** A row of a list is not the page it opens. */
const ROW = /(?<![\w-])rounded-l-card(?![\w-])/;

const isCopy = (text: string) => GROUND.test(text) && CORNERS.test(text) && (FILLS.test(text) || FILLS_A_CELL.every((part) => part.test(text))) && !FLOATS.test(text) && !ROW.test(text);

/** Each class text of a file: a `className`, or a value a name is given, with every condition in it read as one. */
function copiesIn(file: string, text: string): string[] {
  const found: string[] = [];
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const visit = (node: ts.Node) => {
    const value =
      ts.isJsxAttribute(node) ? node.initializer
      : (ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node)) && node.initializer && !ts.isFunctionLike(node.initializer) ? node.initializer
      : undefined;
    const holdsMarkup = (inner: ts.Node): boolean => ts.isJsxElement(inner) || ts.isJsxSelfClosingElement(inner) || ts.isFunctionLike(inner) || ts.forEachChild(inner, holdsMarkup) === true;
    if (value && !holdsMarkup(value) && isCopy(value.getText(source))) {
      found.push(`${file}:${source.getLineAndCharacterOfPosition(value.getStart(source)).line + 1}`);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const shipped = repositoryFiles('src').filter((file) => /\.tsx?$/.test(file) && !/\.(?:test|spec)\.tsx?$/.test(file) && file !== SOURCE);
const copies = shipped.flatMap((file) => copiesIn(file, readFileSync(path.join(process.cwd(), file), 'utf8')));
const filesWithACopy = [...new Set(copies.map((place) => place.replace(/:\d+$/, '')))].sort();

describe('the one box of an area', () => {
  it('is copied by hand on no screen that is not already on the list', () => {
    expect(shipped.length).toBeGreaterThan(1000);
    const isNew = copies.filter((place) => !STILL_BY_HAND.includes(place.replace(/:\d+$/, '')));
    expect(isNew, `Use \`Area\` or \`areaClass\` of ${SOURCE} instead of its classes`).toEqual([]);
  });

  it('keeps no screen on the list whose copy is gone', () => {
    expect(STILL_BY_HAND.filter((file) => !filesWithACopy.includes(file)), 'Take these out of STILL_BY_HAND').toEqual([]);
  });

  it('is read out of every way a class is written, and out of nothing else', () => {
    const refused = [
      'const a = <div className="flex min-h-0 flex-1 rounded-panel bg-[color:var(--color-elevated)]" />;',
      "export const STAGE = 'my-3 flex min-h-0 overflow-hidden rounded-panel bg-[color:var(--color-elevated)]';",
      "const a = <main className={cn('flex flex-1', open && cn(PAGE_GROUND, 'rounded-tl-card'))} />;",
      "const a = <section className={cn('h-full bg-(--terminal-ground)', wide ? 'rounded-page' : 'rounded-t-panel')} />;",
      "const LOOK = { page: 'size-full border rounded-panel bg-[color:var(--color-elevated)]' };",
    ];
    const accepted = [
      'const a = <Area left="fold" right="sheet" className="flex-1" />;',
      "const a = <div className={cn(areaClass({ left: 'pane', right: 'sheet' }), 'flex-1')} />;",
      'const a = <section className="rounded-panel bg-[color:var(--color-elevated)] p-4" />;',
      'const a = <ul className="absolute min-h-0 rounded-panel bg-[color:var(--color-elevated)]" />;',
      'const a = <section className="flex min-h-0 flex-col rounded-panel bg-[color:var(--color-elevated)] p-5" />;',
      'const a = <pre className="min-h-0 flex-1 rounded-card bg-[color:var(--color-elevated)]" />;',
    ];
    expect(refused.map((text) => copiesIn('probe.tsx', text).length)).toEqual(refused.map(() => 1));
    expect(accepted.flatMap((text) => copiesIn('probe.tsx', text))).toEqual([]);
  });
});
