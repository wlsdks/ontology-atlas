import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { CONTRACT, operationsOf } from '../../../scripts/catalogue/contract.mjs';
import { generatedFiles, pageProgram, wireTypes } from '../../../scripts/catalogue/wire-types.mjs';
import { repositoryFiles } from '../../helpers/repository-files';

/**
 * What the page writes by hand of the joint with Rust: no name of a catalogue operation outside the
 * typed `call`, nor one a test answers outside the typed fakes (T2), and no type a generated file
 * could give it (R2). The types written by hand
 * today are `wire-types.json`, a list that only shrinks: by name, so a type may move to another file.
 * `wire-types.mjs` says how one that crosses is told from one only the page uses.
 */
const ROOT = process.cwd();
const LIST = 'tests/contract/architecture/wire-types.json';
/** The commands of the old handler list, whose answers are the page's to describe. */
const COMMANDS = new Set([...readFileSync(path.join(ROOT, 'src-tauri/shrinking-lists.toml'), 'utf8').matchAll(/^(?:shell_)?commands = \[([^\]]*)\]/gm)].flatMap(([, list]) => [...list!.matchAll(/"(\w+)"/g)].map((match) => match[1]!)));
const parsed = (file: string, text: string) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

const shippedPage = new Map(
  repositoryFiles('src')
    .filter((file) => /\.tsx?$/.test(file) && !/\.(?:test|spec)\.tsx?$/.test(file) && !file.startsWith(`${CONTRACT}/`))
    .map((file) => [file, readFileSync(path.join(ROOT, file), 'utf8')] as const),
);

/** The functions whose first argument the compiler holds to the names of the operations. */
const HOLDS_THE_NAME = new Set(['call', 'offer', 'offerAndPress', 'openStream', 'toldRecord']);

/** The types whose keys are the names of the operations. */
const KEYED_BY_NAME = new Set(['Operations', 'Acts', 'Streams']);

/** `Operations['git_status']`: a name that no operation has does not compile. */
function isKeyOfOperations(name: ts.Node): boolean {
  const { parent } = name;
  if (!ts.isLiteralTypeNode(parent) || !ts.isIndexedAccessTypeNode(parent.parent) || parent.parent.indexType !== parent) return false;
  const { objectType } = parent.parent;
  return ts.isTypeReferenceNode(objectType) && ts.isIdentifier(objectType.typeName) && KEYED_BY_NAME.has(objectType.typeName.text);
}

/** A name is typed only where the compiler holds it. */
function namesTypedByHand(files: ReadonlyMap<string, string>, names: ReadonlySet<string>): string[] {
  const found: string[] = [];
  const spelled = new RegExp(`(['"\`])(?:${[...names].join('|')})\\1`);
  for (const [file, text] of files) {
    if (!spelled.test(text)) continue;
    const visit = (node: ts.Node) => {
      if (ts.isStringLiteralLike(node) && names.has(node.text)) {
        const { parent } = node;
        const isTyped = ts.isCallExpression(parent) && parent.arguments[0] === node && ts.isIdentifier(parent.expression) && HOLDS_THE_NAME.has(parent.expression.text);
        if (!isTyped && !isKeyOfOperations(node)) found.push(`[T2] \`"${node.text}"\` is typed by hand in ${file}: ask with \`call\`, for an act \`offer\` or \`offerAndPress\`, or for a stream \`openStream\`, of @/shared/lib/atlas-client`);
      }
      ts.forEachChild(node, visit);
    };
    visit(parsed(file, text));
  }
  return found;
}

const FAKES = 'tests/helpers/fake-operations.ts';
/** What answers an operation in a test, typed by its generated row. */
const TYPED_FAKES = /\b(?:OperationFakes|ActFakes|StreamFakes|PageFakes|invokeOf|fakeOperations)\b/;

/**
 * An operation a test answers where no compiler holds the answer: a command compared with its name,
 * a table of answers by name that no fake type takes, the page's `call` replaced, or a `read` of the
 * page's wrappers replaced outside `asReplies`.
 */
function fakedByHand(files: ReadonlyMap<string, string>, names: ReadonlySet<string>): string[] {
  const found: string[] = [];
  const nameOf = (node: ts.Node | undefined) => (node && (ts.isStringLiteralLike(node) || ts.isIdentifier(node)) ? node.text : '');
  const mayFake = new RegExp(`atlas-client/(?:call|act|open-stream)|tauri-work-status|\\b(?:${[...names].join('|')})\\b`);
  for (const [file, text] of files) {
    if (!mayFake.test(text)) continue;
    const isTyped = TYPED_FAKES.test(text);
    const tell = (what: string) => found.push(`[T2] ${what} by hand in ${file}, where an answer Rust cannot give compiles: fake it with ${FAKES}, a page test with \`fakeOperations(page, { … })\``);
    const visitMock = (node: ts.Node) => {
      if (ts.isCallExpression(node) && nameOf(ts.isPropertyAccessExpression(node.expression) ? node.expression.name : node.expression) === 'asReplies') return;
      if ((ts.isPropertyAssignment(node) || ts.isMethodDeclaration(node)) && /^read[A-Z]/.test(nameOf(node.name))) tell(`\`${nameOf(node.name)}\` is faked`);
      ts.forEachChild(node, visitMock);
    };
    const visit = (node: ts.Node) => {
      const isCompared = ts.isStringLiteralLike(node) && names.has(node.text) && (ts.isCaseClause(node.parent) || ts.isBinaryExpression(node.parent));
      const isKeyed = (ts.isPropertyAssignment(node) || ts.isMethodDeclaration(node)) && names.has(nameOf(node.name)) && !isTyped;
      if (isCompared) tell(`\`${node.text}\` is answered or picked out`);
      if (isKeyed) tell(`\`${nameOf(node.name)}\` is answered`);
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && /^(?:mock|doMock)$/.test(node.expression.name.text)) {
        const mocked = nameOf(node.arguments[0]);
        if (/atlas-client\/(?:call|act|open-stream)$/.test(mocked)) tell('the page\'s ask is faked');
        if (/\/tauri-work-status(?:-field)?$/.test(mocked)) ts.forEachChild(node, visitMock);
      }
      ts.forEachChild(node, visit);
    };
    visit(parsed(file, text));
  }
  return found;
}

/** The files with a channel of their own from before `openStream`, each a command of the old handler list. Only shrinks. */
const OWN_CHANNELS = [
  'src/features/app-update/model/use-app-update.ts',
  'src/features/vault-agent/model/compile/run-compile-turn.ts',
  'src/shared/lib/library/source-text-client.ts',
  'src/shared/lib/llm-connection/tauri-agent-turn.ts',
  'src/shared/lib/open-vault/tauri-open-vault.ts',
  'src/shared/lib/project-source/tauri-agent-file-scan.ts',
  'src/shared/lib/terminal-host/tauri-terminal-link.ts',
  'src/shared/lib/vault-folder/native-vault/tauri-library-sources.ts',
  'src/shared/lib/vault-folder/native-vault/tauri-note-vault.ts',
  'src/shared/lib/workarounds/tauri-workarounds.ts',
];

/** The files outside the client that take Tauri's `Channel`, by an import or out of an awaited one. */
function ownChannels(files: ReadonlyMap<string, string>): string[] {
  const takesChannel = (node: ts.Node): boolean =>
    ((ts.isImportSpecifier(node) || ts.isBindingElement(node)) && (node.propertyName ?? node.name).getText() === 'Channel') ||
    (ts.isPropertyAccessExpression(node) && node.name.text === 'Channel') ||
    Boolean(ts.forEachChild(node, takesChannel));
  return [...files]
    .filter(([file, text]) => !file.startsWith('src/shared/lib/atlas-client/') && text.includes('@tauri-apps/api/core') && /\bChannel\b/.test(text) && takesChannel(parsed(file, text)))
    .map(([file]) => file)
    .sort();
}

function listOffences(committed: readonly string[], now: readonly string[]): string[] {
  const added = now.filter((line) => !committed.includes(line));
  const gone = committed.filter((line) => !now.includes(line));
  return [
    ...added.map((line) => `[R2] types written by hand of what crosses to Rust rose, ${line}: declare what crosses in Rust as an operation (\`pnpm operation:new\`), whose types are generated; a type only the page uses is made from it, and is not sent`),
    ...(gone.length > 0 ? [`[R2] types written by hand of what crosses to Rust fell by ${gone.length}: take ${gone.join(', ')} off ${LIST}, or run this test with ATLAS_LOWER_LISTS=1`] : []),
  ];
}

describe('what the page writes by hand of its joint with Rust', () => {
  const names = new Set(operationsOf(ROOT).map(({ name }) => name));

  it('names an operation only where the compiler holds the name', () => {
    expect(names.size, 'no operation read').toBeGreaterThan(0);
    expect(shippedPage.size, 'the page was not read').toBeGreaterThan(1_000);
    expect(namesTypedByHand(shippedPage, names)).toEqual([]);
  });

  it('answers an operation in a test only where the compiler holds the answer', () => {
    const tests = [...repositoryFiles('src').filter((file) => /\.(?:test|spec)\.tsx?$/.test(file)), ...repositoryFiles('tests').filter((file) => /\.tsx?$/.test(file))];
    expect(tests.length, 'the tests were not read').toBeGreaterThan(1_000);
    expect(fakedByHand(new Map(tests.map((file) => [file, readFileSync(path.join(ROOT, file), 'utf8')])), names)).toEqual([]);
  });

  it.each([
    ['a compared command', "const invoke = (command) => (command === 'shelf_book' ? {} : null);", 1],
    ['a case', "switch (command) { case 'shelf_book': return {}; }", 1],
    ['a table no fake type takes', 'const answers = { shelf_book: () => ({}) };', 1],
    ['the page\'s `call` replaced', "vi.mock('@/shared/lib/atlas-client/call', () => ({ call: async () => null }));", 1],
    ['the page\'s `offer` replaced', "vi.mock('@/shared/lib/atlas-client/act', () => ({ offer: async () => null }));", 1],
    ['a wrapper replaced', "vi.mock('@/shared/lib/work-status/tauri-work-status', () => ({ readLoad: async () => null }));", 1],
    ['a table of the page\'s fakes', 'const fakes: PageFakes = { shelf_book: () => ({}) };', 0],
    ['a typed fake', 'invoke.mockImplementation(invokeOf({ shelf_book: () => ({}) }));', 0],
    ['a wrapper through `asReplies`', "vi.mock('@/shared/lib/work-status/tauri-work-status', async () => (await import('late-read')).asReplies({ readLoad: async () => null }));", 0],
    ['an ask it looks at', "expect(invoke).toHaveBeenCalledWith('shelf_book', {});", 0],
  ])('tells %s', (_, text, count) => {
    expect(fakedByHand(new Map([['src/a.test.ts', text]]), new Set(['shelf_book']))).toHaveLength(count);
  });

  it('hears what flows from Rust only through the client', () => {
    const now = ownChannels(shippedPage);
    const more = now.filter((file) => !OWN_CHANNELS.includes(file));
    expect(more.map((file) => `[R-PAGE-22] \`Channel\` is taken outside the client in ${file}: declare a stream (\`pnpm operation:new -- --kind=stream\`) and read it with \`openStream\``)).toEqual([]);
    expect(OWN_CHANNELS.filter((file) => !now.includes(file)), '[R-PAGE-22] these take no channel now: take them off OWN_CHANNELS').toEqual([]);
  });

  it.each([
    ['an import', "import { Channel as Pipe } from '@tauri-apps/api/core';", 1],
    ['an awaited import', "const { Channel } = await import('@tauri-apps/api/core');", 1],
    ['the whole module', "import * as core from '@tauri-apps/api/core'; new core.Channel();", 1],
    ['another channel', "import { invoke } from '@tauri-apps/api/core'; new BroadcastChannel('Channel');", 0],
  ])('tells a channel taken by %s', (_, text, count) => {
    expect(ownChannels(new Map([['src/a.ts', text]]))).toHaveLength(count);
    expect(ownChannels(new Map([['src/shared/lib/atlas-client/a.ts', text]]))).toEqual([]);
  });

  it('writes no new type by hand of what crosses', () => {
    expect(COMMANDS.size, 'no command read').toBeGreaterThan(0);
    const rust = repositoryFiles('src-tauri').filter((file) => file.endsWith('.rs')).map((file) => readFileSync(path.join(ROOT, file), 'utf8'));
    const contract = repositoryFiles(CONTRACT).map((file) => [file, readFileSync(path.join(ROOT, file), 'utf8')] as const);
    const generated = generatedFiles([...shippedPage, ...contract], rust);
    expect(generated.size, 'no generated file read').toBeGreaterThan(0);
    const now = wireTypes(pageProgram(ROOT, [...shippedPage.keys(), ...contract.map(([file]) => file)]), COMMANDS, generated);
    let committed = JSON.parse(readFileSync(path.join(ROOT, LIST), 'utf8')) as string[];
    if (process.env.ATLAS_LOWER_LISTS) {
      committed = committed.filter((line) => now.includes(line));
      writeFileSync(path.join(ROOT, LIST), `${JSON.stringify(committed, null, 2)}\n`);
    }
    expect(listOffences(committed, now)).toEqual([]);
  });

  it('finds a planted name, and passes one the compiler holds', () => {
    const found = (text: string) => namesTypedByHand(new Map([['src/a.ts', text]]), new Set(['shelf_book']));
    expect(found("void invoke('shelf_book', {});")).toEqual([expect.stringMatching(/^\[T2\] /)]);
    expect(found('const name = `shelf_book`;')).toHaveLength(1);
    expect(found("void call('shelf_book', {}); // 'shelf_book'")).toEqual([]);
    expect(found("void toldRecord('shelf_book', shelf);")).toEqual([]);
    expect(found("void offer('shelf_book', {});")).toEqual([]);
    expect(found("type Shelf = Reply<Operations['shelf_book']['output'], Operations['shelf_book']['code']>;")).toEqual([]);
    expect(found("type Shelf = Answers['shelf_book'];")).toHaveLength(1);
    expect(found("type Name = 'shelf_book';")).toHaveLength(1);
  });

  /** The wire types of a page of these files, asked of one command, `shelf_rows`. */
  function planted(files: Record<string, string>, generated: string[] = []): string[] {
    const texts = new Map<string, string>(Object.entries({ 'src/tauri.ts': 'export declare function invoke<T>(command: string, args?: object): Promise<T>;\nexport declare class Channel<T> { onmessage: (part: T) => void }\nexport declare function listen<T>(name: string, heard: (event: { payload: T }) => void): void;', ...files }).map(([file, text]) => [`/page/${file}`, text]));
    const host: ts.CompilerHost = {
      ...ts.createCompilerHost({}),
      fileExists: (file) => texts.has(file),
      directoryExists: () => true,
      realpath: (file) => file,
      readFile: (file) => texts.get(file),
      getCurrentDirectory: () => '/page',
      getSourceFile: (file) => (texts.has(file) ? parsed(file, texts.get(file)!) : undefined),
    };
    return wireTypes(ts.createProgram([...texts.keys()], { noLib: true, moduleResolution: ts.ModuleResolutionKind.Bundler, module: ts.ModuleKind.ESNext, paths: { '@/*': ['/page/src/*'] } }, host), new Set(['shelf_rows']), new Set(generated));
  }
  const ROW = 'export interface Row { book: Book }\nexport type Book = { title: string };\nexport type Shown = Row & { isOpen: boolean };\n';

  it('counts a type that crosses wherever it stands, and none that only the page uses', () => {
    const uses = (from: string) => `import { invoke } from './tauri';\nimport type { Row } from '${from}';\nexport const rows = () => invoke<Row[]>('shelf_rows');\n`;
    const inBridge = planted({ 'src/tauri-shelf.ts': `import { invoke } from './tauri';\n${ROW}export const rows = () => invoke<Row[]>('shelf_rows');` });
    expect(inBridge).toEqual(['Book', 'Row']);
    expect(planted({ 'src/shelf-protocol.ts': ROW, 'src/tauri-shelf.ts': uses('./shelf-protocol') }), 'a move changes nothing').toEqual(inBridge);
    expect(planted({ 'src/deep/rows.ts': ROW, 'src/deep/index.ts': "export type { Row } from './rows';", 'src/tauri-shelf.ts': uses('@/deep/index') })).toEqual(inBridge);
    expect(planted({ 'src/shelf.ts': ROW })).toEqual([]);
    expect(planted({ 'src/shelf-protocol.ts': ROW, 'src/tauri-shelf.ts': uses('./shelf-protocol') }, ['src/shelf-protocol.ts'])).toEqual([]);
  });

  it('believes a head that says generated only of a file a Rust test names', () => {
    const texts: [string, string][] = [['src/a.ts', '// Generated from `a.rs`.'], ['src/b.ts', '// Generated from `b.rs`.'], ['src/c.ts', 'type C = 1;']];
    expect(generatedFiles(texts, ['const PATH: &str = "src/a.ts";', 'join("../../src/c.ts")'])).toEqual(new Set(['src/a.ts']));
  });

  it.each([
    ['a channel', "import { Channel } from './tauri';\nexport const parts = new Channel<Row>();"],
    ['an event', "import { listen } from './tauri';\nlisten<Row>('shelf-changed', () => undefined);"],
    ['what is sent', "import { invoke } from './tauri';\nexport const put = (row: Row) => invoke<void>('shelf_rows', { row });"],
    ['a helper that names the command', "import { invoke } from './tauri';\nconst ask = (name: string): Promise<Row> => invoke(name);\nexport const row = () => ask('shelf_rows');"],
  ])('counts a type of %s', (_, text) => {
    expect(planted({ 'src/shelf.ts': `${ROW}${text}` })).toEqual(['Book', 'Row']);
  });

  it('counts a second type of one name, and one written in place', () => {
    const asks = (name: string) => `import { invoke } from './tauri';\ntype Row = { ${name}: 1 };\nexport const row = () => invoke<Row>('shelf_rows');`;
    expect(planted({ 'src/a.ts': asks('a'), 'src/b.ts': asks('b') })).toEqual(['Row', 'Row (2)']);
    expect(planted({ 'src/a.ts': "import { invoke } from './tauri';\nexport const row = () => invoke<{ a: 1 }>('shelf_rows');" })).toEqual(['{…} of shelf_rows']);
  });

  it('refuses a type the list lacks, and one it holds too long', () => {
    expect(listOffences(['Row'], ['Row'])).toEqual([]);
    expect(listOffences(['Row'], ['Column'])).toEqual([expect.stringMatching(/^\[R2\] .*rose, Column/), expect.stringMatching(/^\[R2\] .*fell by 1/)]);
  });
});
