#!/usr/bin/env node
// Adds an operation to the app's catalogue: its file, its tests, its line on its domain's list and its types for
// the page. What changes something is asked first which of three changes it is, and that one is written.
//
//   pnpm operation:new -- --domain=work-status --kind=fetch --name=worktree_notes --summary='…'
//   pnpm operation:new -- --domain=machine-facts --belongs-to=machine --kind=query --name=… --summary='…'
//   pnpm operation:new -- --domain=running-board --composition --kind=fetch --name=… --summary='…'
//   pnpm operation:new -- --domain=desk-lamp --feature --kind=cue --name=lamp_flash --summary='…'
//   pnpm operation:new -- --domain=git-review --kind=act --changes=no-way-back|repository|file --name=… --summary='…'
//   … --dry-run      # list what it would write, and write nothing
//
// `--domain` is a service crate, or a module or a composition of the app crate. One that is none of
// them starts as a crate, once `--belongs-to` says which domain of the architecture it serves, or as
// a composition when it joins two domains. With `--feature` it is the folder of a feature that can leave
// whole, `src/features/<domain>/` (docs/architecture/small-features.md). A run that fails puts back what it wrote. The templates
// are compiled with `act-door` (`tests/operation_templates.rs`), so they follow the traits.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { spawnWithInput } from '../lib/spawn-with-input.mjs';
import { CONTRACT, appModule, commandsOf, composition, domains, feature, operationsOf, ownCrate, writerOf } from './contract.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TEMPLATES = 'src-tauri/crates/act-door/tests/operation_templates';
const FAMILY = 'src-tauri/crates/source-rules/tests/family_boundary.rs';
const APP = 'src-tauri/src';
const APP_ROOT = `${APP}/lib.rs`;
const CHECKED_SAVE = '@/shared/lib/vault-folder/checked-save';
const CLIENT = 'src/shared/lib/atlas-client/call.ts';
const FEATURES = `${APP}/features.rs`;
const MAIN_THREAD = 'tests/contract/desktop/command-main-thread.contract.test.ts';
const LISTS = 'src-tauri/shrinking-lists.toml';
const MANIFEST = 'src-tauri/Cargo.toml';
const REGISTER = 'docs/ARCHITECTURE.md';
/** Budget Q36, which test T4 holds. */
const SUMMARY_BYTES = 160;

const pascal = (name) => name.split(/[_-]/).map((word) => word[0].toUpperCase() + word.slice(1)).join('');
const snake = (id) => id.replaceAll('-', '_');
const rustText = (text) => text.replaceAll('\\', '\\\\').replaceAll('"', '\\"');

/** `text` with `lines` before the closing brace of the function `head` opens. */
function insideFunction(text, head, lines) {
  const start = text.indexOf(head);
  const end = text.indexOf('\n}', start);
  if (start === -1 || end === -1) throw new Error(`no \`${head}…\` to add a line to`);
  return `${text.slice(0, end)}\n${lines.join('\n')}${text.slice(end)}`;
}

/** `text` with `lines` after the last line `pattern` finds, or after `otherwise` where none is. */
function afterLast(text, pattern, lines, otherwise = pattern) {
  const last = [...text.matchAll(pattern)].at(-1) ?? [...text.matchAll(otherwise)].at(-1);
  if (!last) throw new Error(`no line like ${pattern} to add one after`);
  const end = last.index + last[0].length;
  return `${text.slice(0, end)}\n${lines.join('\n')}${text.slice(end)}`;
}

/** The three ways to change something (docs/architecture/acts.md, section 4.1), and what each is written as. */
export const CHANGES = {
  'no-way-back': 'nothing keeps what it takes: an act, which shows a person exactly what goes, looks again at the press and keeps a line in the log',
  repository: "it changes a repository, and Git or the change itself keeps what was there: a command that takes the repository's turn",
  file: "it writes a file of the person's own in the open folder: a checked save, which says which text it replaces",
};
const WHICH_CHANGE = `an act is asked first: what becomes of what it changes? Answer with\n${Object.entries(CHANGES).map(([answer, what]) => `  --changes=${answer}\n      ${what}`).join('\n')}\nThe first that fits, from the top. Better than all three is a change that keeps what it takes`;

function checkAsk(root, { domain, kind, changes, name, summary }) {
  if (!['query', 'fetch', 'cue', 'act', 'stream'].includes(kind)) throw new Error('--kind must be query (answered from memory at once), fetch (may wait on a disk or a program, within its deadline), cue (a small effect on the person\'s screen that keeps nothing), act (it changes something) or stream (what flows from one owner in memory: its present, then each item)');
  if (kind === 'act' && !Object.hasOwn(CHANGES, changes ?? '')) throw new Error(WHICH_CHANGE);
  if (kind !== 'act' && changes !== undefined) throw new Error(`--changes is asked of an act: a ${kind} changes nothing`);
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(domain ?? '')) throw new Error('--domain must be lowercase-kebab, as `work-status`');
  if (!/^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/.test(name ?? '')) throw new Error('--name must be snake_case of two words or more, its subject first, as `worktree_notes`');
  if (/_tests?$/.test(name)) throw new Error('--name must not end in _test or _tests, as the file of an operation\'s tests does');
  const lists = readFileSync(path.join(root, LISTS), 'utf8');
  const holds = (list) => (new RegExp(`^${list} = \\[([^\\]]*)\\]`, 'm').exec(lists)?.[1] ?? '').includes(`"${name}"`);
  if (/^(?:get|read|list|fetch)_/.test(name) && !holds('kept_names')) throw new Error(`--name must say what is returned: \`${name.replace(/^[a-z]+_/, '')}\`, not \`${name}\``);
  if (!summary || !summary.endsWith('.') || /[\n\r]|\. /.test(summary)) throw new Error("--summary must be one sentence that ends in a full stop, as --summary='The notes of one worktree.'");
  const bytes = Buffer.byteLength(summary);
  if (bytes > SUMMARY_BYTES) throw new Error(`--summary is ${bytes} bytes, over ${SUMMARY_BYTES}`);
  const taken = operationsOf(root).find((operation) => operation.name === name);
  if (taken) throw new Error(`\`${name}\` is an operation already: ${taken.file}`);
  return { isMoved: holds('commands') };
}

/** The domains a crate may state, from the test that holds them. */
function statedDomains(root) {
  const list = /const DOMAINS: \[&str; \d+\] = \[([^\]]*)\]/.exec(readFileSync(path.join(root, FAMILY), 'utf8'))?.[1] ?? '';
  return [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1]).filter((domain) => domain !== 'shared');
}

/** Where the domain is, or will be: `first` says what its first operation needs, when nothing lists one yet. */
function place(root, { domain, feature: isFeature, composition: isComposition, 'belongs-to': belongsTo }) {
  const has = (file) => existsSync(path.join(root, file));
  if (isFeature) {
    if (!has(`src/features/${domain}/feature.ts`)) throw new Error(`src/features/${domain}/feature.ts is not there: write the feature's page side first (docs/architecture/small-features.md)`);
    return { ...feature(domain), ...(has(feature(domain).list) ? {} : { first: firstOfFeature }) };
  }
  const known = domains(root).find((one) => one.id === domain);
  const module = appModule(domain);
  const moduleFile = [`${module.folder}.rs`, `${module.folder}/mod.rs`].find(has);
  const crate = ownCrate(domain);
  const manifest = `src-tauri/crates/${domain}/Cargo.toml`;
  if (isComposition && (known ? !known.folder.includes('/compositions/') : moduleFile || has(manifest))) throw new Error(`\`${domain}\` is a domain, not a composition: leave --composition out, or name what it joins`);
  if (known) return known;
  if (moduleFile) return { ...module, first: firstOfModule(moduleFile) };
  if (has(manifest)) {
    const kind = /^kind = "([\w-]+)"/m.exec(readFileSync(path.join(root, manifest), 'utf8'))?.[1];
    if (kind !== 'service') throw new Error(`crate \`${domain}\` is a ${kind} crate, and an operation is written in a service crate: name the domain that calls it`);
    return { ...crate, first: firstOfService(manifest) };
  }
  if (isComposition) return { ...composition(domain), first: firstOfComposition };
  const stated = statedDomains(root);
  if (!stated.includes(belongsTo)) throw new Error(`no domain is named \`${domain}\`: a new one starts as a crate. Add --belongs-to=<one of ${stated.join(', ')}>, or --composition when it joins two domains`);
  const linked = new RegExp(`^(?:${domain}\\s*=|\\[(?:[^\\]]*\\.)?(?:dev-|build-)?dependencies\\.${domain}\\])`, 'm');
  if (linked.test(readFileSync(path.join(root, MANIFEST), 'utf8'))) throw new Error(`\`${domain}\` is the name of a crate the app links already: name the domain otherwise`);
  return { ...crate, first: firstOfCrate(belongsTo) };
}

/** The list of a domain with one more line, before the first operation named after it. */
function withOperation(list, line) {
  const file = (one) => one.trim().split(/ |::/)[1];
  const head = list.search(/^ +(?:pub(?:\([a-z]+\))? )?register(?:_typed)? for \w+;$/m);
  const start = list.indexOf('\n', head) + 1;
  const end = list.indexOf('}', start);
  if (head === -1 || end === -1) throw new Error('no `act_door::operations! { register for …; }` to add a line to');
  const lines = list.slice(start, end).split('\n').filter(Boolean);
  const after = lines.findIndex((one) => file(one) > file(line));
  lines.splice(after === -1 ? lines.length : after, 0, line);
  return `${list.slice(0, start)}${lines.join('\n')}\n${list.slice(end)}`;
}

const inRoot = (root) => (file) => readFileSync(path.join(root, file), 'utf8');

/** A template of a new domain, with the domain's names in it. */
const templateOf = (root, at, belongsTo = '') => (file) =>
  inRoot(root)(`${TEMPLATES}/new_domain/${file}`).replaceAll('the-crate', at.crate).replaceAll('the-domain', at.id).replaceAll('TheDomain', pascal(at.id)).replaceAll('belongs-to', belongsTo);

/** An edit that adds `lines` after the last `mod` line of a file, or after its `use` lines. */
const modulesIn = (file, lines) => ({ path: file, lines, into: (text) => afterLast(text, /^(?:pub(?:\([a-z]+\))? )?mod \w+;$/gm, lines, /^use [^;]+;$/gm) });

/** What every first operation needs: its list, its reader, its generator test, and the two places that join the domains. */
function firstOfAny(root, at, { registered, isInApp }) {
  const template = templateOf(root, at);
  const own = (text) => (isInApp ? text.replaceAll(/^( *)pub (struct|register)/gm, '$1pub(crate) $2') : text);
  const types = template('generated_types_tests.rs');
  const map = { act: 'Acts', stream: 'Streams' }[at.kind] ?? 'Operations';
  const type = `${pascal(at.id)}${map}`;
  const joins = new RegExp(`^(?:// eslint-disable.*no-empty-object-type.*\\n)?(export interface ${map})(?: extends (.*))? \\{\\}$`, 'm');
  const imported = `import type { ${type} } from '@/${CONTRACT.slice('src/'.length)}/${at.id}';`;
  return {
    creates: [
      { path: at.list, text: own(template('operations.rs')) },
      { path: `${at.folder}/reads.rs`, text: own(template('reads.rs')) },
      {
        path: `${at.operations}/generated_types_tests.rs`,
        // The app crate may use the standard library's files, so there it has nothing to expect.
        text: isInApp ? types.replace(/#!\[expect\([^]*?\)\]\n\n/, '').replace('.join("../../..")', '.join("..")') : types,
      },
    ],
    edits: [
      { path: APP_ROOT, lines: [registered], into: (text) => insideFunction(text, 'fn register_operations', [registered]) },
      {
        path: CLIENT,
        lines: [imported, `export interface ${map} extends …, ${type} {}`],
        into: (text) => {
          const joined = text.replace(joins, (_, head, others) => `${head} extends ${others ? `${others}, ` : ''}${type} {}`);
          if (joined === text) throw new Error(`${CLIENT} has no \`export interface ${map} … {}\` to join`);
          return afterLast(joined, /^import type .*$/gm, [imported]);
        },
      },
    ],
    generated: [],
  };
}

const registeredInApp = (at) => ({ isInApp: true, registered: `    ${at.module.replace(/^crate::/, '')}operations::register(catalogue, &${at.module.replace(/^crate::/, '')}reads::Reads);` });
const registeredByCrate = (at) => ({ isInApp: false, registered: `    ${snake(at.id)}::register(catalogue, &${snake(at.id)}::Reads);` });
const APP_MODULES = ['pub(crate) mod operations;', 'pub(crate) mod reads;'];

/** A feature's first operation: its module, and its one line. Its page types join the map from its own folder. */
function firstOfFeature(root, at) {
  const line = `    ${snake(at.id)};`;
  return {
    creates: [
      { path: `${at.folder}.rs`, text: inRoot(root)(`${TEMPLATES}/new_feature.rs`) },
      { path: at.list, text: 'use super::Needs;\n\nact_door::operations! {\n    pub(crate) register for Needs;\n}\n' },
    ],
    edits: [{ path: FEATURES, lines: [line], into: (text) => insideFunction(text, 'features! {', [line]) }],
    generated: [],
  };
}

const firstOfModule = (moduleFile) => (root, at) => {
  const first = firstOfAny(root, at, registeredInApp(at));
  return { ...first, edits: [...first.edits, modulesIn(moduleFile, APP_MODULES)] };
};

function firstOfComposition(root, at) {
  const first = firstOfAny(root, at, registeredInApp(at));
  const list = `${APP}/compositions.rs`;
  const line = `pub(crate) mod ${snake(at.id)};`;
  first.creates.push({ path: `${at.folder}.rs`, text: `${APP_MODULES.join('\n')}\n` });
  if (existsSync(path.join(root, list))) first.edits.push(modulesIn(list, [line]));
  else {
    first.creates.push({ path: list, text: `${line}\n` });
    first.edits.push(modulesIn(APP_ROOT, ['mod compositions;']));
  }
  return first;
}

/** The app's line for a crate of its own. */
const dependencyLine = (id) => `${id} = { path = "crates/${id}" }`;
const withDependency = (id) => (text) => afterLast(text, /^[\w-]+ = \{ path = "crates\/[^}]*\}$/gm, [dependencyLine(id)]);
const NEEDS = ['act-door', 'atlas-contract'];

const firstOfCrate = (belongsTo) => (root, at) => {
  const first = firstOfAny(root, at, registeredByCrate(at));
  const template = templateOf(root, at, belongsTo);
  const folder = `src-tauri/crates/${at.id}`;
  first.creates.push(
    { path: `${folder}/Cargo.toml`, text: template('Cargo.toml.txt') },
    { path: `${folder}/clippy.toml`, text: inRoot(root)('src-tauri/crates/source-rules/tests/family_clippy.toml') },
    { path: `${at.folder}/lib.rs`, text: template('lib.rs') },
  );
  const member = `  "crates/${at.id}",`;
  const row = `    ("${at.id}", &[${NEEDS.map((name) => `"${name}"`).join(', ')}]),`;
  first.edits.push(
    { path: MANIFEST, lines: [member, dependencyLine(at.id)], into: (text) => withDependency(at.id)(afterLast(text, /^ {2}"crates\/[\w-]+",$/gm, [member])) },
    {
      path: FAMILY,
      lines: [`const FAMILY: [(&str, &[&str]); <one more>] = [`, row],
      into: (text) => {
        const changed = text.replace(/(const FAMILY: \[\(&str, &\[&str\]\); )(\d+)(\] = \[)/, (_, before, count, after) => `${before}${Number(count) + 1}${after}\n${row}`);
        if (changed === text) throw new Error(`${FAMILY} has no FAMILY list`);
        return changed;
      },
    },
  );
  return { ...first, generated: ['src-tauri/Cargo.lock', REGISTER], isNewCrate: true };
};

/** The lines of a TOML table, by the name each starts with. */
const entriesOf = (toml, table) => new Map([...(new RegExp(`^\\[${table}\\]\\n((?:(?!\\[).*\\n?)*)`, 'm').exec(toml)?.[1] ?? '').matchAll(/^([\w-]+) = .*$/gm)].map((match) => [match[1], match[0]]));

function withEntries(toml, table, lines) {
  if (lines.length === 0) return toml;
  const head = `[${table}]\n`;
  const at = `\n${toml}`.indexOf(`\n${head}`);
  if (at !== -1) return `${toml.slice(0, at + head.length)}${lines.join('\n')}\n${toml.slice(at + head.length)}`;
  const lints = toml.search(/^\[lints/m);
  const end = lints === -1 ? toml.length : lints;
  return `${toml.slice(0, end).trimEnd()}\n\n${head}${lines.join('\n')}\n\n${toml.slice(end)}`;
}

/** A service crate that has an owner and no operation: what it says already stays as it is. */
const firstOfService = (manifest) => (root, at) => {
  const read = inRoot(root);
  const first = firstOfAny(root, at, registeredByCrate(at));
  const template = templateOf(root, at)('Cargo.toml.txt');
  const lacks = (table) => [...entriesOf(template, table)].filter(([name]) => !entriesOf(read(manifest), table).has(name)).map(([, line]) => line);
  const [needs, tests] = [lacks('dependencies'), lacks('dev-dependencies')];
  if (needs.length + tests.length > 0) first.edits.push({ path: manifest, lines: [...needs, ...tests], into: (text) => withEntries(withEntries(text, 'dependencies', needs), 'dev-dependencies', tests) });
  const lines = ['mod operations;', 'mod reads;', 'pub use operations::register;', 'pub use reads::Reads;'];
  first.edits.push({ path: `${at.folder}/lib.rs`, lines, into: (text) => `${text.trimEnd()}\n\n${lines.slice(0, 2).join('\n')}\n\n${lines.slice(2).join('\n')}\n` });
  if (!new RegExp(`^${at.id}\\s*=`, 'm').test(read(MANIFEST))) first.edits.push({ path: MANIFEST, lines: [dependencyLine(at.id)], into: withDependency(at.id) });
  const row = new RegExp(`(\\(\\s*"${at.id}",\\s*&\\[)([^\\]]*)(\\])`);
  const [, , listed] = row.exec(read(FAMILY)) ?? [];
  if (listed === undefined) throw new Error(`${FAMILY} has no row for \`${at.id}\`: a service crate is on its FAMILY list`);
  const allowed = NEEDS.filter((name) => !listed.includes(`"${name}"`)).map((name) => `"${name}"`);
  if (allowed.length > 0) first.edits.push({ path: FAMILY, lines: [allowed.join(', ')], into: (text) => text.replace(row, (_, head, names, end) => `${head}${[names.trim().replace(/,$/, ''), ...allowed].filter(Boolean).join(', ')}${end}`) });
  return { ...first, generated: ['src-tauri/Cargo.lock'] };
};

/** The type the domain's operations are answered by, and its path from the crate's root. */
function readerOf(list, at) {
  const type = /^ +(?:pub(?:\([a-z]+\))? )?register(?:_typed)? for (\w+);$/m.exec(list)?.[1];
  const from = type && new RegExp(`^use ((?:\\w+::)+)${type};$`, 'm').exec(list)?.[1];
  if (!from) throw new Error(`${at.list}: \`operations!\` names no reader this can read: \`register for Reads;\` with a \`use\` line for its type`);
  return { type, path: `${from.replace(/^super::/, at.module)}${type}` };
}

const stub = (file, name) => `#[test]
fn ${name}() {
    panic!(
        "[R-TEST-13] \`${file}\` still holds the scaffold's stub \`${name}\`: write it, or say in the pull request why it does not apply"
    );
}
`;

/** The edits with those of one file in one. */
function byFile(edits) {
  const files = new Map();
  for (const edit of edits) {
    const before = files.get(edit.path);
    files.set(edit.path, before ? { path: edit.path, lines: [...before.lines, ...edit.lines], into: (text) => edit.into(before.into(text)) } : edit);
  }
  return [...files.values()];
}

/** A change of a repository: a command of a crate cut from the app, since only a command takes a turn. */
function planTurn({ domain, name, summary, feature: isFeature, composition: isComposition, 'belongs-to': belongsTo }, root) {
  const crate = commandsOf(root, domain);
  const goes = 'a change of a repository is a command of the crate that owns it';
  if (isFeature) throw new Error(`${goes}, so it stays when the feature leaves: write it with --domain=<that crate>, as git-review, without --feature, and ask it from the page side of the feature`);
  if (isComposition || belongsTo || !crate) throw new Error(`${goes}: --domain must be one with a \`commands.rs\`, as git-review, and \`${domain}\` is none`);
  const { folder } = ownCrate(domain, crate);
  const template = readFileSync(path.join(root, `${TEMPLATES}/new_turn.rs`), 'utf8');
  const itsTests = `\n#[cfg(test)]\n#[path = "${name}_tests.rs"]\nmod tests;\n`;
  const handler = `            ${snake(crate)}::commands::${name},`;
  const command = `  "${name}",`;
  const afterHead = (head, line) => (text) => {
    if (!text.includes(head)) throw new Error(`no \`${head.trim()}\` to add a line to`);
    return text.replace(head, () => `${head}${line}\n`);
  };
  return {
    creates: [
      { path: `${folder}/${name}.rs`, text: `${template}${itsTests}`.replaceAll('pub(crate)', 'pub').replaceAll('new_turn', name).replaceAll('new-turn', name.replaceAll('_', '-')).replace('What it answers.', () => summary) },
      { path: `${folder}/${name}_tests.rs`, text: ['looks_again_once_it_holds_the_turn', 'says_what_it_refuses'].map((rest) => stub(`${name}_tests.rs`, `${name}_${rest}`)).join('\n') },
    ],
    edits: byFile([
      modulesIn(`${folder}/lib.rs`, [`mod ${name};`]),
      { path: `${folder}/commands.rs`, lines: [`pub use super::${name}::*;`], into: (text) => `${text.trimEnd()}\npub use super::${name}::*;\n` },
      { path: APP_ROOT, lines: [handler], into: afterHead('tauri::generate_handler![\n', handler) },
      { path: LISTS, lines: [command], into: (text) => withCommand(text, command) },
    ]),
    generated: [],
    crate,
    cargo: ['check'],
  };
}

/** The list of commands with one more line, in name order. */
function withCommand(text, line) {
  const start = text.search(/^commands = \[$/m);
  if (start === -1) throw new Error(`${LISTS} has no \`commands = [\` to add a line to`);
  const lines = text.slice(start, text.indexOf('\n]', start)).split('\n');
  const at = lines.findIndex((one, index) => index > 0 && one > line);
  return `${text.slice(0, start)}${lines.toSpliced(at === -1 ? lines.length : at, 0, line).join('\n')}${text.slice(text.indexOf('\n]', start))}`;
}

/** A save of a person's file: the page side of a feature, through the one door the page writes by. */
function planSave({ domain, name, summary, feature: isFeature }, root) {
  if (!isFeature) throw new Error(`a file of the open folder is saved by the page, through \`openToChange\` of ${CHECKED_SAVE}: call it where the screen saves. This writes the draft of a feature, with --feature`);
  place(root, { domain, feature: true });
  const file = `src/features/${domain}/model/${name.replaceAll('_', '-')}`;
  const called = `${pascal(name)[0].toLowerCase()}${pascal(name).slice(1)}`;
  return {
    creates: [
      {
        path: `${file}.ts`,
        text: `import { openToChange } from '${CHECKED_SAVE}';

export const FILE = 'name-the-file.md';

/**
 * ${summary} Call it when the text is shown and keep the answer: its \`write\` replaces exactly that text,
 * and throws \`ChangedOnDiskError\` once another program wrote the file.
 */
export const ${called} = (folder: FileSystemDirectoryHandle) => openToChange(folder, FILE);
`,
      },
      {
        path: `${file}.test.ts`,
        text: `import { afterEach, expect, it, vi } from 'vitest';

import { openAppDisk } from '@/tests/helpers/app-disk';
import { ChangedOnDiskError } from '@/shared/lib/vault-folder/native-vault/changed-on-disk';
import { FILE, ${called} } from './${name.replaceAll('_', '-')}';

afterEach(() => vi.unstubAllGlobals());

it('keeps what another program wrote since the text was shown', async () => {
  const disk = openAppDisk({ [FILE]: '# Shown' });
  const shown = await ${called}(disk.folder);
  disk.write(FILE, '# Theirs');
  await expect(shown.write('# Mine')).rejects.toBeInstanceOf(ChangedOnDiskError);
  expect(disk.text(FILE)).toBe('# Theirs');
});

it('says so to the person, and keeps what they wrote', () => {
  expect.fail("[R-TEST-13] \`${name.replaceAll('_', '-')}.test.ts\` still holds the scaffold's stub: write it, or say in the pull request why it does not apply");
});
`,
      },
    ],
    edits: [],
    generated: [],
  };
}

/**
 * Everything `ask` writes: new files with their text, and the lines added to files that are there.
 * It reads the repository and changes nothing.
 */
export function plan(ask, root = ROOT) {
  const { isMoved } = checkAsk(root, ask);
  const { kind, name, summary } = ask;
  if (ask.changes === 'repository') return planTurn(ask, root);
  if (ask.changes === 'file') return planSave(ask, root);
  const at = place(root, ask);
  const first = at.first?.(root, { ...at, kind }) ?? { creates: [], edits: [], generated: [] };
  const listed = (file) => first.creates.find((one) => one.path === file)?.text ?? readFileSync(path.join(root, file), 'utf8');
  const reader = readerOf(listed(at.list), at);
  const writer = at.first ? at : writerOf(root, at);
  const type = pascal(name);
  const template = readFileSync(path.join(root, `${TEMPLATES}/new_${kind}.rs`), 'utf8');
  const itsTests = `\n#[cfg(test)]\n#[path = "${name}_tests.rs"]\nmod tests;\n`;
  const written = {
    path: `${at.operations}/${name}.rs`,
    text: `${template}${itsTests}`.replaceAll('crate::the_domain::TheDomain', reader.path).replaceAll('TheDomain', reader.type).replaceAll(`New${pascal(kind)}`, type).replaceAll(`new_${kind}`, name).replaceAll(`new-${kind}`, name.replaceAll('_', '-')).replace('What it answers.', () => rustText(summary)),
  };
  const tests = { path: `${at.operations}/${name}_tests.rs`, text: [kind === 'act' ? 'changes_nothing_that_changed_since_the_offer' : 'answers_what_it_is_asked', 'has_a_test_for_each_failure'].map((rest) => stub(`${name}_tests.rs`, `${name}_${rest}`)).join('\n') };
  const line = `    ${kind} ${name}::${type};`;
  const edits = [{ path: at.list, lines: [line], into: (text) => withOperation(text, line) }];
  // A file this makes is written once, with its lines in it.
  const made = first.creates.map((one) => ({ ...one, text: edits.filter((edit) => edit.path === one.path).reduce((text, edit) => edit.into(text), one.text) }));
  const isMade = (file) => made.some((one) => one.path === file);
  return {
    creates: [written, tests, ...made],
    edits: byFile([...edits.filter((edit) => !isMade(edit.path)), ...first.edits]),
    generated: [writer.contract ?? `${CONTRACT}/${writer.id}.ts`, ...first.generated],
    crate: at.crate,
    cargo: ['test', '-p', writer.crate, '--lib', ask.feature ? 'features::generated_types_tests' : `${writer.module.replace(/^crate::/, '')}operations::generated_types_tests`],
    isNewCrate: Boolean(first.isNewCrate),
    isMoved,
    type,
  };
}

export function listed({ creates, edits, generated }) {
  return [
    ...creates.map((file) => `new        ${file.path}`),
    ...edits.map((edit) => `${`+${edit.lines.length}`.padEnd(10)} ${edit.path}`),
    ...generated.map((file) => `generated  ${file}`),
  ].join('\n');
}

/**
 * Writes what `made` holds and runs `finish`. When either fails, every file is put back as it was, the
 * generated ones too, and the error says so.
 */
export function write(made, root = ROOT, finish = () => {}) {
  const at = (file) => path.join(root, file);
  const edited = made.edits.map((edit) => ({ path: edit.path, text: edit.into(readFileSync(at(edit.path), 'utf8')) }));
  const there = made.creates.find((file) => existsSync(at(file.path)));
  if (there) throw new Error(`${there.path} is there already`);

  const kept = [...made.edits.map((edit) => edit.path), ...made.generated].filter((file) => existsSync(at(file))).map((file) => ({ file, bytes: readFileSync(at(file)) }));
  const keptFiles = new Set(kept.map(({ file }) => file));
  const added = [...made.creates.map((file) => file.path), ...made.generated].filter((file) => !keptFiles.has(file));
  const folders = [];
  try {
    for (const file of made.creates) {
      const folder = path.dirname(at(file.path));
      const topmost = mkdirSync(folder, { recursive: true });
      for (let one = folder; topmost && one.length >= topmost.length; one = path.dirname(one)) folders.push(one);
      writeFileSync(at(file.path), file.text, { flag: 'wx' });
    }
    for (const file of edited) writeFileSync(at(file.path), file.text);
    finish();
  } catch (error) {
    for (const { file, bytes } of kept) if (!bytes.equals(readFileSync(at(file)))) writeFileSync(at(file), bytes);
    for (const file of added) rmSync(at(file), { force: true });
    for (const folder of folders.sort((one, other) => other.length - one.length)) rmdirSync(folder);
    throw new Error(`${error.message}\nNothing is kept: every file is as it was before this run.`);
  }
}

/** The runs that lay the files out and write what is generated from them. */
function generate(made) {
  const answered = (program, args, ended) => {
    if (ended.status !== 0) throw new Error(`\`${program} ${args.join(' ')}\` failed:\n${ended.error?.message ?? ended.stderr.split('\n').filter((line) => !/^\s*Compiling/.test(line)).join('\n')}${ended.stdout ?? ''}`);
    return ended.stdout;
  };
  const cargo = (args, env) => answered('cargo', args, spawnSync('cargo', args, { cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 1 << 26 }));
  const formatted = (args, input) => answered('rustfmt', args, spawnWithInput('rustfmt', args, { cwd: ROOT, input, encoding: 'utf8' }));
  const edition = /^edition = "(\d+)"/m.exec(readFileSync(path.join(ROOT, MANIFEST), 'utf8'))?.[1];
  // One file at a time from its text: rustfmt given a path also writes the modules that file names.
  for (const { path: file } of [...made.creates, ...made.edits].filter((one) => one.path.endsWith('.rs'))) {
    writeFileSync(path.join(ROOT, file), formatted(['--edition', edition], readFileSync(path.join(ROOT, file), 'utf8')));
  }
  const manifest = ['--manifest-path', MANIFEST];
  if (made.cargo) cargo([made.cargo[0], ...manifest, ...made.cargo.slice(1)], { ATLAS_WRITE_CONTRACT: '1' });
  if (made.isNewCrate) cargo(['test', ...manifest, '-p', 'source-rules', '--test', 'family_boundary', 'the_register'], { ATLAS_WRITE_REGISTER: '1' });
}

/** What is left to do by hand, in an order in which each step can pass. */
export function nextSteps(made, ask) {
  const inOrder = (steps) => steps.map((step, at) => `  ${at + 1}. ${step}`).join('\n');
  if (ask.changes === 'repository') return inOrder(stepsOfTurn(made, ask));
  if (ask.changes === 'file') return inOrder(stepsOfSave(made, ask));
  const [operation, tests] = made.creates;
  const moved = [
    `${APP}/lib.rs: take \`${ask.name}\` off \`generate_handler!\`, and delete its \`#[tauri::command]\` function once its body is in the operation.`,
    `src/: ask with \`call('${ask.name}', …)\` of @/shared/lib/atlas-client/call where \`invoke('${ask.name}', …)\` stands, and take its types from ${CONTRACT}/. Delete those the page wrote by hand; those an older test generates into a \`*-protocol.ts\`, take off that test.`,
    `${MAIN_THREAD}: delete the row of \`${ask.name}\`, as an operation names no thread.`,
    'ATLAS_LOWER_LISTS=1 pnpm catalogue:check -- --write takes the command off the lists that only shrink.',
    'pnpm typecheck names each page file that still imports a type you deleted.',
  ];
  const steps = [
    `${operation.path}: the fields it takes and answers, on \`#[wire(…)]\` types${ask.kind === 'fetch' ? ', its deadline, a share of that for each part the answer can do without' : ''}, and its body.${ask.kind === 'fetch' && !ask.feature ? ' A read of one vault or repository takes it as `AskedVault` or `AskedRepository` and names it in `subject`, so one that hangs costs the others nothing.' : ''} A failure of its own is an enum with \`#[lists_codes] impl FailureCode\`, and each code has a sentence in every ${ask.feature ? 'language of its own words, under failures.<code>' : 'messages/<locale>/failures.json'}.`,
    ...(ask.kind === 'act' ? stepsOfAct(ask) : []),
    `${tests.path}: two stubs that fail until you write them.${ask.kind === 'act' ? ' For the first, offer, change what the offer read, press, and find it as it was: `src-tauri/crates/workarounds/src/fix_worktree/deletion/tests.rs` does so through `Door::with_log_in`.' : ''}`,
    ...(['fetch', 'act'].includes(ask.kind) ? [] : [`${operation.path}: say in NEVER_WAITS why it never waits. ${{ query: 'If it can wait, it is a fetch.', stream: 'Whoever reads for the stream publishes to its `StreamOwner`; opening only finds that owner.' }[ask.kind] ?? 'What changes a file, a program or another computer is an act.'}`]),
    ...(ask.kind === 'stream' ? stepsOfStream(ask) : []),
    ...(made.isMoved ? moved : ['pnpm catalogue:check -- --write']),
    `pnpm rust:test -p ${made.crate} ${ask.name}`,
  ];
  return inOrder(steps);
}

const stepsOfAct = (ask) => [
  '`Seen` holds every fact the choice rests on, and `look` reads each again from the world, never from the target. `offer` and `look` change nothing, and `perform` waits for nothing without a deadline.',
  '`claims` names what no other change may touch meanwhile, as `Claim::repository` or `Claim::file`; left out, only two presses of this act wait for each other. `recorded` names what goes by a short name, never by a path a person keeps private.',
  `src/: \`offer('${ask.name}', …)\` of @/shared/lib/atlas-client/act, show what it answers, then \`press\` that offer. \`unknown\` and a failure are two sentences: only a failure says that nothing was changed.${ask.feature ? '' : ` The first act of a domain that has operations joins the page's map where it is asked: \`declare module '@/shared/lib/atlas-client/call' { interface Acts extends ${pascal(ask.domain)}Acts {} }\`.`}`,
];

const stepsOfStream = (ask) => [
  `The domain keeps one \`StreamOwner<${pascal(ask.name)}>\` for each thing told and calls \`publish(item)\`: \`fold\` takes the item into the present, and dropping the owner ends the stream.`,
  `src/: \`openStream('${ask.name}', input, { onSnapshot, onItem, onFailed })\` of @/shared/lib/atlas-client/open-stream, and call what it returns to close it. \`onItem\` does what \`fold\` does, and \`onSnapshot\` replaces everything.${ask.feature ? '' : ` The first stream of a domain that has operations joins the page's map where it is opened: \`declare module '@/shared/lib/atlas-client/call' { interface Streams extends ${pascal(ask.domain)}Streams {} }\`.`}`,
];

const stepsOfTurn = (made, ask) => [
  `${made.creates[0].path}: \`change\` looks at the repository again and changes it; whatever it calls is lent \`&Turn\`. Only \`change\` runs Git, by \`hardened_git\`.`,
  `${made.creates[1].path}: two stubs that fail until you write them.`,
  `src/: ask with \`invoke('${ask.name}', { vaultPath })\`.`,
  `${LISTS}: \`${ask.name}\` stands on \`commands\`, a list that otherwise only shrinks. Say in the pull request what keeps what was there before.`,
  `pnpm rust:test -p ${made.crate} ${ask.name}`,
];

const stepsOfSave = (made) => [
  `${made.creates[0].path}: name the file, and pass the folder its caller has open.`,
  `${made.creates[1].path}: one stub that fails until you write it.`,
  `pnpm vitest run ${made.creates[1].path}`,
];

function main(argv) {
  const ask = {};
  for (const arg of argv) {
    const [, key, value] = /^--(domain|kind|changes|name|summary|belongs-to|composition|feature|dry-run)(?:=(.*))?$/s.exec(arg) ?? [];
    if (!key || ['composition', 'feature', 'dry-run'].includes(key) !== (value === undefined)) throw new Error(`unknown argument: ${arg}. Usage: pnpm operation:new -- --domain=<domain> --kind=query|fetch|cue|act|stream [--changes=no-way-back|repository|file] --name=<name> --summary='<one sentence.>' [--feature | --belongs-to=<domain of the architecture> | --composition] [--dry-run]`);
    ask[key] = value ?? true;
  }
  const made = plan(ask);
  console.log(listed(made));
  if (ask['dry-run']) return;
  // An interrupt ends the running cargo, and with a listener here the run then fails and puts back.
  process.on('SIGINT', () => {});
  write(made, ROOT, () => generate(made));
  console.log(`\nWritten. Next:\n${nextSteps(made, ask)}`);
}

if (import.meta.main) {
  try {
    main(process.argv.slice(2).filter((arg) => arg !== '--'));
  } catch (error) {
    console.error(`[operation:new] ${error.message}`);
    process.exit(1);
  }
}
