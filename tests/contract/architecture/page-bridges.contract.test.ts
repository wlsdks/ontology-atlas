import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { CONTRACT, operationsOf } from '../../../scripts/catalogue/contract.mjs';
import { repositoryFiles } from '../../helpers/repository-files';

/**
 * What the page writes by hand of the joint with Rust: no name of a catalogue operation outside the
 * typed `call` (T2), and no type a generated file could give it (R2). The types that stand in a
 * bridge today are `bridge-types.json`, a list that only shrinks.
 */
const ROOT = process.cwd();
const LIST = 'tests/contract/architecture/bridge-types.json';
const parsed = (file: string, text: string) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

const shippedPage = new Map(
  repositoryFiles('src')
    .filter((file) => /\.tsx?$/.test(file) && !/\.(?:test|spec)\.tsx?$/.test(file) && !file.startsWith(`${CONTRACT}/`))
    .map((file) => [file, readFileSync(path.join(ROOT, file), 'utf8')] as const),
);

/** A name is typed only where the compiler holds it: as the first argument of `call`. */
function namesTypedByHand(files: ReadonlyMap<string, string>, names: ReadonlySet<string>): string[] {
  const found: string[] = [];
  const spelled = new RegExp(`(['"\`])(?:${[...names].join('|')})\\1`);
  for (const [file, text] of files) {
    if (!spelled.test(text)) continue;
    const visit = (node: ts.Node) => {
      if (ts.isStringLiteralLike(node) && names.has(node.text)) {
        const { parent } = node;
        const isTyped = ts.isCallExpression(parent) && parent.arguments[0] === node && ts.isIdentifier(parent.expression) && parent.expression.text === 'call';
        if (!isTyped) found.push(`[T2] \`"${node.text}"\` is typed by hand in ${file}: ask with \`call('${node.text}', …)\` of @/shared/lib/atlas-client`);
      }
      ts.forEachChild(node, visit);
    };
    visit(parsed(file, text));
  }
  return found;
}

/** Each type a bridge declares, exported or not, as `file: Type`. */
function bridgeTypes(files: ReadonlyMap<string, string>): string[] {
  return [...files]
    .filter(([file]) => /\/tauri-[^/]+\.ts$/.test(file))
    .flatMap(([file, text]) =>
      parsed(file, text).statements.flatMap((statement) =>
        ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement) || ts.isEnumDeclaration(statement) ? [`${file}: ${statement.name.text}`] : [],
      ),
    )
    .sort();
}

function listOffences(committed: readonly string[], now: readonly string[]): string[] {
  const added = now.filter((line) => !committed.includes(line));
  const gone = committed.filter((line) => !now.includes(line));
  return [
    ...added.map((line) => `[R2] types declared by hand in bridges rose, ${line}: declare the answer in Rust as an operation (\`pnpm operation:new\`), whose types are generated`),
    ...(gone.length > 0 ? [`[R2] types declared by hand in bridges fell by ${gone.length}: take ${gone.join(', ')} off ${LIST}, or run this test with ATLAS_LOWER_LISTS=1`] : []),
  ];
}

describe('what the page writes by hand of its joint with Rust', () => {
  const names = new Set(operationsOf(ROOT).map(({ name }) => name));

  it('names an operation only where the compiler holds the name', () => {
    expect(names.size, 'no operation read').toBeGreaterThan(0);
    expect(shippedPage.size, 'the page was not read').toBeGreaterThan(1_000);
    expect(namesTypedByHand(shippedPage, names)).toEqual([]);
  });

  it('declares no new type in a bridge', () => {
    const now = bridgeTypes(shippedPage);
    let committed = JSON.parse(readFileSync(path.join(ROOT, LIST), 'utf8')) as string[];
    if (process.env.ATLAS_LOWER_LISTS) {
      committed = committed.filter((line) => now.includes(line));
      writeFileSync(path.join(ROOT, LIST), `${JSON.stringify(committed, null, 2)}\n`);
    }
    expect(now.length, 'no bridge type read').toBeGreaterThan(0);
    expect(listOffences(committed, now)).toEqual([]);
  });

  it('finds a planted name and a planted type, and passes the right ones', () => {
    const planted = (text: string) => namesTypedByHand(new Map([['src/a.ts', text]]), new Set(['shelf_book']));
    expect(planted("void invoke('shelf_book', {});")).toEqual([expect.stringMatching(/^\[T2\] /)]);
    expect(planted('const name = `shelf_book`;')).toHaveLength(1);
    expect(planted("void call('shelf_book', {}); // 'shelf_book'")).toEqual([]);

    const types = (text: string) => bridgeTypes(new Map([['src/tauri-shelf.ts', text], ['src/shelf.ts', 'type Ours = 1;']]));
    const before = types("import type { Book } from '@/shared/contract/shelf';\ninterface Row { a: 1 }");
    expect(before).toEqual(['src/tauri-shelf.ts: Row']);
    expect(listOffences(before, before)).toEqual([]);
    const renamed = types('export type Column = 1;');
    expect(listOffences(before, renamed)).toEqual([expect.stringMatching(/^\[R2\] .*Column/), expect.stringMatching(/^\[R2\] .*fell by 1/)]);
  });
});
