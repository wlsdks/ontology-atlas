import { readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { eachNode } from '../../helpers/parsed-source';
import { repositoryFiles } from '../../helpers/repository-files';

/**
 * Blocks a message no code asks for: `used-message-keys-exist` is the other direction. A key is read
 * when a namespace the code names and the rest of the key both stand in it, the rest whole, under a
 * subtree read with `t.raw`, or fitting a composed key whose gaps hold words the code has. What
 * is asked of a translator its own file binds is read in that one's namespace and no other.
 */

const ROOT = process.cwd();

/** Written ahead of a draft spec's later slice, by the spec: each goes when its screen reads it or the spec drops it. */
const SPECIFIED: Record<string, readonly string[]> = {
  'docs/specs/2026-12-25-agent-accounts.md': [
    'agents.accounts.newTasks', 'agents.accounts.opensWith', 'agents.accounts.usedIn',
    'agents.accounts.usedInMany', 'agents.accounts.computer', 'agents.accounts.menu',
    'agents.accounts.chatOwn', 'agents.accounts.program',
    'agents.accounts.change', 'agents.accounts.alias', 'agents.accounts.missing',
    'agents.accounts.choose', 'agents.accounts.unchoose', 'agents.accounts.notIt',
    'agents.accounts.checking', 'agents.accounts.noAnswer', 'agents.accounts.signedOut',
    'agents.accounts.endsSoon', 'agents.accounts.keyUsed', 'agents.accounts.switched',
    'agents.accounts.before', 'agents.accounts.accept', 'agents.accounts.folderGone',
    'agents.accounts.repick', 'agents.accounts.otherAccount', 'agents.accounts.rename',
    'agents.accounts.showFolder', 'agents.accounts.takeOff',
    'agents.accounts.takenOff', 'agents.accounts.putBack', 'agents.accounts.signOut.action',
    'agents.accounts.signOut.ask', 'agents.accounts.signOut.body', 'agents.accounts.signOut.confirm',
    'agents.accounts.signOut.cancel', 'agents.accounts.signOut.failed', 'agents.accounts.inUse',
    'agents.accounts.add.action', 'agents.accounts.add.here',
    'agents.accounts.add.hereWhat', 'agents.accounts.add.elsewhere',
    'agents.accounts.add.elsewhereWhat', 'agents.accounts.add.looking', 'agents.accounts.add.none',
    'agents.accounts.add.use', 'agents.accounts.add.chooseFolder', 'agents.accounts.add.notSignedIn',
    'agents.accounts.add.listed', 'agents.accounts.add.fresh', 'agents.accounts.add.share',
    'agents.accounts.add.shareWhat', 'agents.accounts.add.apart', 'agents.accounts.add.waiting',
    'agents.accounts.add.consoleWarn', 'agents.accounts.add.stop', 'agents.accounts.add.notFinished',
    'agents.accounts.add.same', 'workStatus.taskAccount.label', 'workStatus.taskAccount.pick',
    'workStatus.taskAccount.once', 'workStatus.taskAccount.keep', 'workStatus.taskAccount.signedOut',
    'workStatus.taskAccount.startSwitched', 'workStatus.taskAccount.pickOne', 'workStatus.taskAccount.gone',
    'workStatus.taskAccount.noConversation', 'workStatus.taskAccount.goneKept', 'workStatus.taskAccount.manage',
    'workStatus.taskAccount.checking', 'workStatus.taskAccount.notStarted', 'workStatus.taskAccount.notChecked',
    'workStatus.taskAccount.otherAccount', 'workStatus.taskAccount.keyUsed', 'workStatus.taskAccount.noProgram',
    'workStatus.taskAccount.tooOld', 'workStatus.taskAccount.scriptDecides', 'workStatus.taskAccount.removed',
    'workStatus.taskAccount.tryAgain',
    'agents.accounts.usage.afterAnswer', 'agents.accounts.usage.none',
    'agents.accounts.updateToSee', 'agents.accounts.notRead', 'agents.accounts.shellDecides',
    'workStatus.taskAccount.usageFiveHour', 'workStatus.taskAccount.usageWeekly',
  ],
  'docs/specs/2026-12-24-start-work.md': [
    'workStatus.startWork.pane.changedFiles', 'workStatus.startWork.pane.code',
    'workStatus.startWork.pane.test', 'workStatus.startWork.pane.doc', 'workStatus.startWork.pane.folderOf', 'workStatus.startWork.pane.rest',
    'workStatus.startWork.pane.more', 'workStatus.startWork.pane.open', 'workStatus.startWork.pane.moreDeleted', 'workStatus.startWork.pane.noText',
    'workStatus.startWork.pane.now', 'workStatus.startWork.pane.deleted', 'workStatus.startWork.pane.none',
    'workStatus.startWork.look.name', 'workStatus.startWork.look.reach', 'workStatus.startWork.look.color',
    'workStatus.startWork.look.font', 'workStatus.startWork.look.size', 'workStatus.startWork.look.smaller', 'workStatus.startWork.look.larger',
    'workStatus.startWork.look.keep', 'workStatus.startWork.look.restore', 'workStatus.startWork.look.settings',
    'workStatus.startWork.look.openInWork', 'workStatus.startWork.look.keywords', 'workStatus.startWork.look.copy',
    'workStatus.startWork.look.paste', 'workStatus.startWork.look.find', 'workStatus.startWork.look.theme.graphite',
    'workStatus.startWork.look.theme.fog', 'workStatus.startWork.look.theme.nightsea', 'workStatus.startWork.look.theme.pine',
    'workStatus.startWork.look.theme.plum',
  ],
  'docs/specs/2026-12-09-workshop-tower.md': [
    'workStatus.act.leftover.button', 'workStatus.act.leftover.what', 'workStatus.act.leftover.ask', 'workStatus.act.leftover.result',
  ],
  'docs/specs/2026-12-19-fixed-later.md': [
    'harness.checks.missed.cameBack', 'harness.checks.missed.checking', 'harness.checks.missed.column.kind',
    'harness.checks.missed.column.last', 'harness.checks.missed.column.times', 'harness.checks.missed.detail.open',
    'harness.checks.missed.detail.since', 'harness.checks.missed.detail.times', 'harness.checks.missed.detail.what',
    'harness.checks.missed.detail.why', 'harness.checks.missed.dropped', 'harness.checks.missed.foundBy',
    'harness.checks.missed.kinds', 'harness.checks.missed.none.body', 'harness.checks.missed.none.title',
    'harness.checks.missed.notGit', 'harness.checks.missed.notLooked', 'harness.checks.missed.pathLead',
    'harness.checks.missed.retry', 'harness.checks.missed.shallow', 'harness.checks.missed.title',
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
}

const GAP = '\0';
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

/** Adds the words of one source. O(nodes). */
function readWords(file: string, text: string, words: Words): void {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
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

const emptyWords = (): Words => ({ literals: new Set(), loose: new Set(), asked: { whole: new Set(), raw: new Set(), composed: new Set() }, members: new Set(), raw: new Set(), composed: new Map(), parts: [] });

describe('a message no code asks for', () => {
  it('every key of the catalogue is read', () => {
    const catalog = JSON.parse(readFileSync(path.join(ROOT, 'messages/en.json'), 'utf8'));
    const words = emptyWords();
    const sources = [...filesUnder('src', /\.tsx?$/), ...filesUnder('scripts/web', /\.(?:ts|tsx|mjs)$/)];
    for (const file of sources) readWords(file, readFileSync(file, 'utf8'), words);
    // A code Rust answers with fills a gap too.
    for (const file of filesUnder('src-tauri', /\.rs$/)) {
      readRustCodes(readFileSync(file, 'utf8'), words);
    }
    expect(sources.length, 'the scan read no source files').toBeGreaterThan(1000);
    expect(words.composed.size + words.asked.composed.size, 'the scan read no composed keys').toBeGreaterThan(200);
    expect(words.asked.whole.size, 'the scan placed no key in a namespace').toBeGreaterThan(1000);
    expect(unreadKeys(catalog, words).sort()).toEqual(Object.values(SPECIFIED).flat().sort());
    for (const spec of Object.keys(SPECIFIED)) {
      expect(readFileSync(path.join(ROOT, spec), 'utf8'), `${spec} is still to build`).toMatch(/^status: draft$/m);
    }
  });

  it('probe: an unread key is caught, and each way of reading one passes', () => {
    const unread = (source: string, tree: object) => {
      const words = emptyWords();
      readWords('probe.tsx', source, words);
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
    readWords('probe.tsx', "useTranslations('failures');", words);
    readRustCodes('coded(\n&format!("job-{}", refusal.code()), ""); "no-name"', words);
    expect(unreadKeys({ failures: { 'job-no-name': 'a', 'job-gone': 'b' } }, words)).toEqual(['failures.job-gone']);
    // A translator handed in, or a key from a table, may be of any namespace.
    for (const asked of ["function row(t) { return t('title'); }", "function row(s) { return s('title'); }", "const KEY = { open: 'title' };"]) expect(unread(`${elsewhere} ${asked}`, LONE), asked).toEqual([]);
  });
});
