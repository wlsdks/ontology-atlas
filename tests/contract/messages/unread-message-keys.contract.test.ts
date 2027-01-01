import { readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { eachNode } from '../../helpers/parsed-source';
import { repositoryFiles } from '../../helpers/repository-files';

/**
 * Blocks a message no code asks for: `used-message-keys-exist` is the other direction. A key is read
 * when a namespace the code names and the rest of the key both stand in it, the rest whole, under a
 * subtree read with `t.raw`, or fitting a composed key. What is asked of a translator its own file binds
 * is read in that one's namespace and no other, and a composed key reads what its type says it can be;
 * only where the type is any string do its gaps hold every word the code has.
 */

const ROOT = process.cwd();

/** Written ahead of a draft spec's later slice, by the spec: each goes when its screen reads it or the spec drops it. */
const SPECIFIED: Record<string, readonly string[]> = {
  'docs/specs/2026-12-27-settings-that-follow-the-person.md': [
    'settingsGathered.terminal.shellDefault',
  ],
  'docs/specs/2026-12-25-agent-accounts.md': [
    'agents.accounts.endsSoon', 'agents.accounts.signOut.action',
    'agents.accounts.signOut.ask', 'agents.accounts.signOut.body', 'agents.accounts.signOut.confirm',
    'agents.accounts.signOut.cancel', 'agents.accounts.signOut.failed',
    'workStatus.taskAccount.startSwitched', 'workStatus.taskAccount.pickOne',
    'workStatus.taskAccount.usageFiveHour', 'workStatus.taskAccount.usageWeekly',
  ],
  'docs/specs/2026-12-09-workshop-tower.md': [
    'workStatus.act.leftover.button', 'workStatus.act.leftover.what', 'workStatus.act.leftover.ask', 'workStatus.act.leftover.result',
  ],
  'docs/specs/2026-12-19-fixed-later.md': [
    'harness.checks.missed.cameBack', 'harness.checks.missed.checking',
    'harness.checks.missed.column.last',
    'harness.checks.missed.detail.since', 'harness.checks.missed.detail.times', 'harness.checks.missed.detail.what',
    'harness.checks.missed.detail.why', 'harness.checks.missed.dropped', 'harness.checks.missed.foundBy',
    'harness.checks.missed.kinds', 'harness.checks.missed.none.body',
    'harness.checks.missed.notGit', 'harness.checks.missed.notLooked', 'harness.checks.missed.pathLead',
    'harness.checks.missed.retry', 'harness.checks.missed.shallow',
    'harness.checks.missed.unchecked', 'harness.checks.missed.unfinished', 'harness.checks.missed.unknown',
    'harness.checks.missed.unreadable', 'harness.checks.missed.zone',
  ],
};

function filesUnder(dir: string, wanted: RegExp): string[] {
  return repositoryFiles(dir)
    .filter((file) => wanted.test(file) && !/\.test\.tsx?$|(?:^|\/)data\//.test(file))
    .map((file) => path.join(ROOT, file));
}

/** What the code says that a key can be read by. */
interface Words {
  literals: Set<string>;
  /** The literals that name no one namespace: a table's, or asked of a translator handed in. */
  loose: Set<string>;
  /** Asked of a translator its file binds, each with the namespace: whole keys, `t.raw` subtrees and composed keys. */
  asked: { whole: Set<string>; raw: Set<string>; composed: Set<string> };
  /** Names of members and properties, which a composed key's gap is often filled from. */
  members: Set<string>;
  raw: Set<string>;
  /** Composed strings, each gap a NUL; `namespaces` are the ones its file names, for one with no word of its own. */
  composed: Map<string, Set<string>>;
  /** Composed strings asked of a bound translator, which another one's gap may hold. */
  parts: string[];
  /** How many composed keys their type told whole. */
  told: number;
}

const GAP = '\0';
/** Above this a composed string is read as any string, so two wide gaps cannot fill the memory. */
const MOST_TEXTS = 2_000;
const letters = (text: string) => text.replaceAll(GAP, '').replace(/[^A-Za-z]/g, '').length;

/**
 * The namespaces of each translator a file binds, without the names it also gives to anything else.
 * O(nodes).
 */
function translatorsOf(source: ts.SourceFile): Map<string, Set<string>> {
  const bound = new Map<string, Set<string>>();
  const otherwise = new Set<string>();
  eachNode(source, new Map([ts.SyntaxKind.VariableDeclaration, ts.SyntaxKind.Parameter, ts.SyntaxKind.BindingElement].map((kind) => [kind, (node: ts.VariableDeclaration | ts.ParameterDeclaration | ts.BindingElement) => {
    if (!ts.isIdentifier(node.name)) return;
    const call = node.initializer;
    const namespace = call && ts.isCallExpression(call) && ts.isIdentifier(call.expression) && call.expression.text === 'useTranslations' ? call.arguments[0] : undefined;
    if (namespace && ts.isStringLiteralLike(namespace)) bound.set(node.name.text, (bound.get(node.name.text) ?? new Set()).add(namespace.text));
    else otherwise.add(node.name.text);
  }])));
  for (const name of otherwise) bound.delete(name);
  return bound;
}

/** The keys an argument can be: itself, or either side of a choice. */
function choicesOf(node: ts.Expression): (ts.StringLiteralLike | ts.TemplateExpression)[] {
  if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) return [node];
  if (ts.isParenthesizedExpression(node)) return choicesOf(node.expression);
  return ts.isConditionalExpression(node) ? [...choicesOf(node.whenTrue), ...choicesOf(node.whenFalse)] : [];
}

/** A composed string with its gaps, or null for one that holds the gap's own character: a joined identity, never a key. */
function templateOf(node: ts.TemplateExpression): string | null {
  const words = [node.head.text, ...node.templateSpans.map((span) => span.literal.text)];
  return words.some((word) => word.includes(GAP)) ? null : words.join(GAP);
}

const parsed = (file: string, text: string) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

/** The texts of a type that is a choice of fixed ones, or null for any other. */
function fixedTexts(type: ts.Type): string[] | null {
  const members = type.isUnion() ? type.types : [type];
  return members.every((member) => member.isStringLiteral()) ? members.map(({ value }) => value) : null;
}

/** Every text a composed key can be, or null where a gap can be any string, or a cast says so and not the code. */
function textsOfType(node: ts.TemplateExpression, types: ts.TypeChecker): string[] | null {
  if (node.templateSpans.some(({ expression }) => ts.isAsExpression(expression))) return null;
  const whole = fixedTexts(types.getTypeAtLocation(node));
  if (whole) return whole;
  // Handed to a translator that takes any string: what fills each gap still tells.
  let texts = [node.head.text];
  for (const { expression, literal } of node.templateSpans) {
    const gap = fixedTexts(types.getTypeAtLocation(expression));
    if (!gap || texts.length * gap.length > MOST_TEXTS) return null;
    texts = texts.flatMap((text) => gap.map((filled) => text + filled + literal.text));
  }
  return texts;
}

/** Adds the words of one source, whose composed keys `types` tells where it has the source. O(nodes). */
function readWords(source: ts.SourceFile, words: Words, types: ts.TypeChecker | null = null): void {
  const { text } = source;
  const namespaces = new Set<string>();
  const here: string[] = [];
  // A file that names no `useTranslations` binds no translator.
  const translators = text.includes('useTranslations') ? translatorsOf(source) : new Map<string, Set<string>>();
  const placed = new Set<ts.Node>();
  /** What the first argument of a call names, by who is asked. */
  const readCall = (node: ts.CallExpression, first: ts.Expression) => {
    const called = node.expression;
    const method = ts.isPropertyAccessExpression(called) ? called.name.text : null;
    const callee = ts.isPropertyAccessExpression(called) ? called.expression : called;
    const askedOf = ts.isIdentifier(callee) ? translators.get(callee.text) : undefined;
    if (askedOf) {
      for (const key of choicesOf(first)) {
        placed.add(key);
        const told = types && ts.isTemplateExpression(key) ? textsOfType(key, types) : null;
        if (told) {
          words.told += 1;
          for (const text of told) for (const namespace of askedOf) words.asked.whole.add(`${namespace}.${text}`);
          const template = templateOf(key as ts.TemplateExpression);
          if (template !== null) words.parts.push(template);
          continue;
        }
        const into = ts.isTemplateExpression(key) ? words.asked.composed : method === 'raw' ? words.asked.raw : words.asked.whole;
        const text = ts.isTemplateExpression(key) ? templateOf(key) : key.text;
        if (text !== null) for (const namespace of askedOf) into.add(`${namespace}.${text}`);
      }
    }
    if (!ts.isStringLiteralLike(first)) return;
    if (method === 'raw') {
      if (!placed.has(first)) words.raw.add(first.text);
    }
    else if (ts.isIdentifier(called) && called.text === 'useTranslations') namespaces.add(first.text);
    // The preview plates ask under a scope of the namespace their host hands in.
    else if (ts.isIdentifier(called) && called.text === 'usePreviewCopy') words.literals.add(`previewStage.${first.text}`);
  };
  const readString = (node: ts.StringLiteralLike) => {
    words.literals.add(node.text);
    if (!placed.has(node)) words.loose.add(node.text);
  };
  const readProperty = ({ name }: ts.PropertyAssignment | ts.PropertySignature) => {
    if (ts.isIdentifier(name)) words.members.add(name.text);
  };
  eachNode(source, new Map<ts.SyntaxKind, (node: never) => void>([
    [ts.SyntaxKind.CallExpression, (node: ts.CallExpression) => {
      if (node.arguments[0]) readCall(node, node.arguments[0]);
    }],
    [ts.SyntaxKind.StringLiteral, readString],
    [ts.SyntaxKind.NoSubstitutionTemplateLiteral, readString],
    [ts.SyntaxKind.TemplateExpression, (node: ts.TemplateExpression) => {
      const template = templateOf(node);
      // Asked of a translator handed in, whose type knows the keys though this file names no namespace.
      const told = placed.has(node) || !types ? null : textsOfType(node, types);
      if (told) {
        for (const text of told) words.loose.add(text);
        if (template !== null) words.parts.push(template);
        return;
      }
      if (template !== null) (placed.has(node) ? words.parts : here).push(template);
    }],
    [ts.SyntaxKind.PropertyAssignment, readProperty],
    [ts.SyntaxKind.PropertySignature, readProperty],
    [ts.SyntaxKind.PropertyAccessExpression, (node: ts.PropertyAccessExpression) => words.members.add(node.name.text)],
  ]));
  for (const template of here) {
    // An address, a class list or an identity joined by a constant, whose gaps stand side by side.
    if (/[\s/<>=:#]/.test(template) || template.includes(GAP + GAP)) continue;
    const known = words.composed.get(template) ?? new Set();
    for (const namespace of namespaces) known.add(namespace);
    words.composed.set(template, known);
  }
}

/** Adds the codes of one Rust source: each literal, and what `coded(&format!("prefix-{}", …))` composes one from. O(text). */
function readRustCodes(text: string, words: Words): void {
  for (const [, code] of text.matchAll(/"([\w.-]+)"/g)) { words.literals.add(code!); words.loose.add(code!); }
  for (const [, prefix] of text.matchAll(/\bcoded\(\s*&format!\(\s*"([\w.-]+)\{\}"/g)) words.composed.set(prefix! + GAP, new Set());
}

/** The keys of `catalog` nothing in `words` reads. O(keys x composed strings). */
function unreadKeys(catalog: Record<string, unknown>, words: Words): string[] {
  const { literals, loose, asked, members, raw } = words;
  const pattern = (template: string) => new RegExp(`^${template.split(GAP).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\w.-]*)')}$`);
  const composed = [...words.composed].map(([template, namespaces]) => ({ matches: pattern(template), worded: letters(template) > 2, namespaces }));
  // A gap's value can itself be composed, as `org.${kind}` fills `scopes.${key}`.
  const askedComposed = [...asked.composed].map(pattern);
  const parts = [...words.composed.keys(), ...words.parts].filter((template) => letters(template) > 2).map(pattern);
  const separated = (word: string, by: string) => word.replace(/(?!^)[A-Z]/g, (letter) => by + letter.toLowerCase());
  const said = (text: string) => text === '' || /^\d+$/.test(text) || literals.has(text) || members.has(text);
  const word = (text: string) =>
    said(text) || literals.has(separated(text, '-')) || literals.has(separated(text, '_')) ||
    // Two words joined in camel case: `codex` and `Skills`.
    text.split(/(?=[A-Z])/).every((piece) => said(piece) || said(piece.toLowerCase()));
  const fills = (text: string) => literals.has(text) || text.split('.').every(word) ||
    parts.some((part) => part.exec(text)?.slice(1).every((gap) => gap.split('.').every(word)));
  const unread: string[] = [];
  const walk = (node: object, at: string[]) => {
    for (const [name, value] of Object.entries(node)) {
      const full = [...at, name];
      if (value && typeof value === 'object') {
        walk(value as object, full);
        continue;
      }
      const splits = full.map((_, index) => [full.slice(0, index).join('.'), full.slice(index).join('.')] as const)
        .filter(([namespace]) => namespace === '' || literals.has(namespace));
      const whole = full.join('.');
      // The sets first: a few hundred patterns are tried only for a key that stands in none of them.
      const read = asked.whole.has(whole) || splits.some(([, key]) => loose.has(key)) || [...asked.raw].some((subtree) => whole.startsWith(`${subtree}.`)) ||
        splits.some(([, key]) => [...raw].some((subtree) => key.startsWith(`${subtree}.`))) ||
        askedComposed.some((matches) => matches.exec(whole)?.slice(1).every(fills)) || splits.some(([namespace, key]) =>
        composed.some(({ matches, worded, namespaces }) =>
          (worded || namespaces.has(namespace)) && (matches.exec(key)?.slice(1).every(fills) ?? false)));
      if (!read) unread.push(whole);
    }
  };
  walk(catalog, []);
  return unread;
}

const emptyWords = (): Words => ({ literals: new Set(), loose: new Set(), asked: { whole: new Set(), raw: new Set(), composed: new Set() }, members: new Set(), raw: new Set(), composed: new Map(), parts: [], told: 0 });

describe('a message no code asks for', () => {
  it('every key of the catalogue is read', () => {
    const catalog = JSON.parse(readFileSync(path.join(ROOT, 'messages/en.json'), 'utf8'));
    const words = emptyWords();
    const sources = [...filesUnder('src', /\.tsx?$/), ...filesUnder('scripts/web', /\.(?:ts|tsx|mjs)$/)];
    const { fileNames, options } = ts.getParsedCommandLineOfConfigFile(path.join(ROOT, 'tsconfig.app.json'), {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: ({ messageText }) => { throw new Error(ts.flattenDiagnosticMessageText(messageText, '\n')); } })!;
    const program = ts.createProgram(fileNames.filter((file) => !/\.test\.tsx?$/.test(file)), options);
    for (const file of sources) {
      const typed = program.getSourceFile(file);
      readWords(typed ?? parsed(file, readFileSync(file, 'utf8')), words, typed ? program.getTypeChecker() : null);
    }
    // A code Rust answers with fills a gap too.
    for (const file of filesUnder('src-tauri', /\.rs$/)) {
      readRustCodes(readFileSync(file, 'utf8'), words);
    }
    expect(sources.length, 'the scan read no source files').toBeGreaterThan(1000);
    expect(words.composed.size + words.asked.composed.size, 'the scan read no composed keys').toBeGreaterThan(200);
    expect(words.told, 'the types told no composed key').toBeGreaterThan(300);
    expect(words.asked.whole.size, 'the scan placed no key in a namespace').toBeGreaterThan(1000);
    expect(unreadKeys(catalog, words).sort()).toEqual(Object.values(SPECIFIED).flat().sort());
    for (const spec of Object.keys(SPECIFIED)) {
      expect(readFileSync(path.join(ROOT, spec), 'utf8'), `${spec} is still to build`).toMatch(/^status: draft$/m);
    }
  });

  it('probe: an unread key is caught, and each way of reading one passes', () => {
    const unread = (source: string, tree: object) => {
      const words = emptyWords();
      readWords(parsed('probe.tsx', source), words);
      return unreadKeys({ desk: tree }, words);
    };
    const ask = "const t = useTranslations('desk');";
    expect(unread(`${ask} t('title');`, { title: 'a', tower: { gone: 'b' } })).toEqual(['desk.tower.gone']);
    expect(unread(`${ask} t(\`state.\${state}\`); const states = ['open'];`, { state: { open: 'a', shut: 'b' } })).toEqual(['desk.state.shut']);
    expect(unread("const t = useTranslations('desk.row'); t('name');", { row: { name: 'a' } })).toEqual([]);
    expect(unread(`${ask} t.raw('relations');`, { relations: { uses: 'a' } })).toEqual([]);
    expect(unread(`${ask} t(\`\${phase}.\${kind}\`); type Kind = 'active' | 'read';`, { active: { read: 'a' } })).toEqual([]);
    expect(unread(`${ask} t(\`what.\${\`\${tool}Skills\`}\`); const tool = 'codex';`, { what: { codexSkills: 'a' } })).toEqual([]);
    // The same last word asked elsewhere, whole or composed, reads nothing here.
    const elsewhere = "const names = 'desk'; const s = useTranslations('shelf');";
    const LONE = { title: 'a' };
    for (const asked of ["s('title');", "s(open ? 'title' : 'name');", "s.rich('title');"]) expect(unread(`${elsewhere} ${asked}`, LONE), asked).toEqual(['desk.title']);
    for (const asked of ["s(`title.${kind}`); const kind = 'open';", "s.raw('title');"]) expect(unread(`${elsewhere} ${asked}`, { title: { open: 'a' } }), asked).toEqual(['desk.title.open']);
    // An identity joined from parts is no key, whatever stands between them.
    for (const id of ['`title\\u0000${label}`', '`title${SEP}${label}`']) expect(unread(`const names = ['desk', 'Label', ${id}];`, { titleLabel: 'a' }), id).toEqual(['desk.titleLabel']);
    // A code Rust composes reads the keys its own words finish, and no other.
    const words = emptyWords();
    readWords(parsed('probe.tsx', "useTranslations('failures');"), words);
    readRustCodes('coded(\n&format!("job-{}", refusal.code()), ""); "no-name"', words);
    expect(unreadKeys({ failures: { 'job-no-name': 'a', 'job-gone': 'b' } }, words)).toEqual(['failures.job-gone']);
    // A translator handed in, or a key from a table, may be of any namespace.
    for (const asked of ["function row(t) { return t('title'); }", "function row(s) { return s('title'); }", "const KEY = { open: 'title' };"]) expect(unread(`${elsewhere} ${asked}`, LONE), asked).toEqual([]);
  });

  it('probe: a composed key reads what its type can be, and every word only where the type is any string', () => {
    const TREE = { list: { going: 'a', folderEmpty: 'b' } };
    const unread = (key: string) => {
      const source = `declare function useTranslations(at: string): (key: \`list.\${'going' | 'folderEmpty'}\`) => string; const t = useTranslations('desk');
        declare const standing: 'going'; declare const any: string; const spare = ['folder', 'empty', 'going']; ${key};`;
      const host = ts.createCompilerHost({});
      const file = parsed('probe.ts', source);
      const program = ts.createProgram(['probe.ts'], { noLib: true, types: [] }, { ...host, getSourceFile: (name) => (name === 'probe.ts' ? file : undefined) });
      const words = emptyWords();
      readWords(program.getSourceFile('probe.ts')!, words, program.getTypeChecker());
      return unreadKeys({ desk: TREE }, words);
    };
    expect(unread('t(`list.${standing}`)')).toEqual(['desk.list.folderEmpty']);
    expect(unread('t(`list.${any}`)')).toEqual([]);
    expect(unread("t(`list.${any as 'going'}`)")).toEqual([]);
    // A translator handed in, which takes any string.
    expect(unread('const say = (hand: (key: string) => string) => hand(`list.${standing}`)')).toEqual(['desk.list.folderEmpty']);
    expect(unread('const say = (hand: (key: string) => string) => hand(`list.${any}`)')).toEqual([]);
  });
});
