import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * Blocks a message no code asks for: `used-message-keys-exist` is the other direction. A key is read
 * when a namespace the code names and the rest of the key both stand in it, the rest whole, under a
 * subtree read with `t.raw`, or fitting a composed key whose gaps hold words the code has.
 */

const ROOT = process.cwd();

/** Written ahead of a draft spec's later slice, by the spec: each goes when its screen reads it or the spec drops it. */
const SPECIFIED: Record<string, readonly string[]> = {
  'docs/specs/2026-12-09-workshop-tower.md': [
    'workStatus.act.leftover.button', 'workStatus.act.leftover.what', 'workStatus.act.leftover.ask', 'workStatus.act.leftover.result',
    'workStatus.act.devServer.button', 'workStatus.act.devServer.what', 'workStatus.act.devServer.ask', 'workStatus.act.devServer.result',
    'workStatus.act.devServer.stillRunning', 'workStatus.act.expected', 'workStatus.act.returned', 'workStatus.act.confirm',
    'workStatus.act.cancel', 'workStatus.act.stopping', 'workStatus.act.changed', 'workStatus.axis.agents', 'workStatus.axis.now',
    'workStatus.foot.ago', 'workStatus.foot.cadence', 'workStatus.foot.failed', 'workStatus.foot.merged', 'workStatus.foot.worktrees',
    'workStatus.path.back', 'workStatus.path.computer',
    'workStatus.path.worktrees', 'workStatus.roster.title',
    'workStatus.row.live.ask', 'workStatus.row.subagent.ended', 'workStatus.row.subagent.quiet',
    'workStatus.tower.other', 'workStatus.tower.pressure.critical', 'workStatus.tower.pressure.normal',
    'workStatus.tower.pressure.warning', 'workStatus.tower.subagents.quiet', 'workStatus.tower.subagents.row',
    'workStatus.tower.subagents.title', 'workStatus.tower.subagents.unknown', 'workStatus.tower.windows', 'workStatus.waits.none',
  ],
  'docs/specs/2026-12-22-work-monitor.md': [
    'workStatus.tab.label', 'workStatus.tab.sessions', 'workStatus.tab.timeline', 'workStatus.tab.resources', 'workStatus.tab.worktrees',
    'workStatus.bar.cpu', 'workStatus.bar.memory', 'workStatus.bar.ports', 'workStatus.bar.portCount',
    'workStatus.bar.more', 'workStatus.bar.open', 'workStatus.bar.wait', 'workStatus.list.calm',
    'workStatus.row.justStarted', 'workStatus.row.seeCommits', 'workStatus.field.label',
    'workStatus.field.oneFile', 'workStatus.field.manyFiles', 'workStatus.field.window', 'workStatus.field.knownFrom', 'workStatus.field.recent',
    'workStatus.field.read', 'workStatus.field.changed', 'workStatus.field.other', 'workStatus.field.moreFiles', 'workStatus.field.newFile',
    'workStatus.field.reading', 'workStatus.field.failed', 'workStatus.reads.turnOn', 'workStatus.timeline.cpu', 'workStatus.timeline.memory',
    'workStatus.timeline.range', 'workStatus.timeline.unitCores', 'workStatus.timeline.unitMemory', 'workStatus.timeline.tools',
    'workStatus.timeline.failed', 'workStatus.timeline.commit', 'workStatus.timeline.wait', 'workStatus.timeline.recordedFrom',
    'workStatus.timeline.first', 'workStatus.timeline.running', 'workStatus.resources.cpu', 'workStatus.resources.memory',
    'workStatus.resources.freeCores', 'workStatus.resources.freeMemory', 'workStatus.resources.ports', 'workStatus.resources.programs',
    'workStatus.resources.cores', 'workStatus.resources.gb', 'workStatus.resources.outside', 'workStatus.resources.count',
    'workStatus.resources.system', 'workStatus.resources.noPorts', 'workStatus.trees.unfinished', 'workStatus.trees.unchanged',
    'workStatus.trees.merged', 'workStatus.trees.uncommitted', 'workStatus.trees.ahead', 'workStatus.trees.behind', 'workStatus.trees.lastCommit',
    'workStatus.trees.subagent', 'workStatus.trees.read', 'workStatus.trees.onlyMain', 'workStatus.platform.windows', 'workStatus.platform.linux',
    'atlasGit.monitorWorktrees', 'workStatus.bar.off', 'workStatus.bar.unread', 'workStatus.list.newSteps',
    'workStatus.say.waits', 'workStatus.field.heading', 'workStatus.field.headingOne', 'workStatus.field.number', 'workStatus.field.twice',
    'workStatus.field.seeTwice', 'workStatus.field.twiceShort', 'workStatus.field.stepsOff', 'workStatus.reads.files.label', 'workStatus.reads.files.caption',
    'workStatus.reads.files.status', 'workStatus.timeline.peak', 'workStatus.timeline.summary', 'workStatus.timeline.asTable',
    'workStatus.timeline.asChart', 'workStatus.timeline.time', 'workStatus.timeline.toolsColumn', 'workStatus.timeline.command',
    'workStatus.resources.rest', 'workStatus.resources.small', 'workStatus.resources.under', 'workStatus.resources.outsidePrograms',
    'workStatus.act.devServer.memory', 'workStatus.act.devServer.step', 'workStatus.act.devServer.stopping', 'workStatus.act.devServer.again',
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

/**
 * Temporary, ends with slice Z of the Monitor build (`docs/specs/2026-12-22-work-monitor.md`): its
 * slices start and stop reading these keys in parallel, so either way passes until the last one.
 */
const READ_OR_NOT_WHILE_MONITOR_IS_BUILT = /^(?:workStatus\.|atlasGit\.monitorWorktrees$)/;

function filesUnder(dir: string, wanted: RegExp): string[] {
  return readdirSync(path.join(ROOT, dir), { recursive: true, encoding: 'utf8' })
    .filter((file) => wanted.test(file) && !/\.test\.tsx?$|(?:^|\/)(?:data|target)\//.test(file))
    .map((file) => path.join(ROOT, dir, file));
}

/** What the code says that a key can be read by. */
interface Words {
  literals: Set<string>;
  /** Names of members and properties, which a composed key's gap is often filled from. */
  members: Set<string>;
  raw: Set<string>;
  /** Composed strings, each gap a NUL; `namespaces` are the ones its file names, for one with no word of its own. */
  composed: Map<string, Set<string>>;
}

const GAP = '\0';
const letters = (text: string) => text.replaceAll(GAP, '').replace(/[^A-Za-z]/g, '').length;

/** Adds the words of one source. O(nodes). */
function readWords(file: string, text: string, words: Words): void {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const namespaces = new Set<string>();
  const here: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node)) words.literals.add(node.text);
    else if (ts.isTemplateExpression(node)) here.push(node.head.text + node.templateSpans.map((span) => GAP + span.literal.text).join(''));
    else if ((ts.isPropertyAssignment(node) || ts.isPropertySignature(node)) && ts.isIdentifier(node.name)) words.members.add(node.name.text);
    else if (ts.isPropertyAccessExpression(node)) words.members.add(node.name.text);
    else if (ts.isCallExpression(node) && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) {
      const [{ text: first }] = node.arguments as unknown as [ts.StringLiteralLike];
      if (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'raw') words.raw.add(first);
      else if (ts.isIdentifier(node.expression) && node.expression.text === 'useTranslations') namespaces.add(first);
      // The preview plates ask under a scope of the namespace their host hands in.
      else if (ts.isIdentifier(node.expression) && node.expression.text === 'usePreviewCopy') words.literals.add(`previewStage.${first}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  for (const template of here) {
    if (/[\s/<>=:#]/.test(template)) continue;
    const known = words.composed.get(template) ?? new Set();
    for (const namespace of namespaces) known.add(namespace);
    words.composed.set(template, known);
  }
}

/** The keys of `catalog` nothing in `words` reads. O(keys x composed strings). */
function unreadKeys(catalog: Record<string, unknown>, words: Words): string[] {
  const { literals, members, raw } = words;
  const pattern = (template: string) => new RegExp(`^${template.split(GAP).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\w.-]*)')}$`);
  const composed = [...words.composed].map(([template, namespaces]) => ({ matches: pattern(template), worded: letters(template) > 2, namespaces }));
  // A gap's value can itself be composed, as `org.${kind}` fills `scopes.${key}`.
  const parts = [...words.composed.keys()].filter((template) => letters(template) > 2).map(pattern);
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
      const read = splits.some(([namespace, key]) =>
        literals.has(key) || [...raw].some((subtree) => key.startsWith(`${subtree}.`)) ||
        composed.some(({ matches, worded, namespaces }) =>
          (worded || namespaces.has(namespace)) && (matches.exec(key)?.slice(1).every(fills) ?? false)));
      if (!read) unread.push(full.join('.'));
    }
  };
  walk(catalog, []);
  return unread;
}

const emptyWords = (): Words => ({ literals: new Set(), members: new Set(), raw: new Set(), composed: new Map() });

describe('a message no code asks for', () => {
  it('every key of the catalogue is read', () => {
    const catalog = Object.fromEntries(readdirSync(path.join(ROOT, 'messages/en')).filter((file) => file.endsWith('.json'))
      .map((file) => [file.slice(0, -5), JSON.parse(readFileSync(path.join(ROOT, 'messages/en', file), 'utf8'))]));
    const words = emptyWords();
    const sources = [...filesUnder('src', /\.tsx?$/), ...filesUnder('scripts/web', /\.(?:ts|tsx|mjs)$/)];
    for (const file of sources) readWords(file, readFileSync(file, 'utf8'), words);
    // A code Rust answers with fills a gap too.
    for (const file of filesUnder('src-tauri', /\.rs$/)) {
      for (const [, code] of readFileSync(file, 'utf8').matchAll(/"([\w.-]+)"/g)) words.literals.add(code!);
    }
    expect(sources.length, 'the scan read no source files').toBeGreaterThan(1000);
    expect(words.composed.size, 'the scan read no composed keys').toBeGreaterThan(200);
    const settled = (keys: string[]) => keys.filter((key) => !READ_OR_NOT_WHILE_MONITOR_IS_BUILT.test(key)).sort();
    expect(settled(unreadKeys(catalog, words))).toEqual(settled(Object.values(SPECIFIED).flat()));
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
  });
});
