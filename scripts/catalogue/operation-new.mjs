#!/usr/bin/env node
// Adds a read to the app's catalogue: its file, its tests, its line on its domain's list and its
// types for the page.
//
//   pnpm operation:new -- --domain=work-status --kind=fetch --name=worktree_notes --summary='…'
//   pnpm operation:new -- --domain=machine-facts --belongs-to=machine --kind=query --name=… --summary='…'
//   … --dry-run      # list what it would write, and write nothing
//
// `--domain` is a module of the app crate or a crate. One that is neither starts as a crate, once
// `--belongs-to` says which domain of the architecture it serves. The templates are compiled with
// `act-door` (`tests/operation_templates.rs`), so they follow the traits.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { CONTRACT, domains, operationsOf } from './contract.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TEMPLATES = 'src-tauri/crates/act-door/tests/operation_templates';
const FAMILY = 'src-tauri/crates/confined-files/tests/family_boundary.rs';
const APP = 'src-tauri/src';
const CLIENT = 'src/shared/lib/atlas-client/call.ts';
const LISTS = 'src-tauri/shrinking-lists.toml';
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

function checkAsk(root, { domain, kind, name, summary }) {
  if (kind === 'act') throw new Error('an act needs the act door, which slice S10 brings (docs/architecture/migration.md): until then write it as today, a command of the handler list');
  if (!['query', 'fetch'].includes(kind)) throw new Error('--kind must be query (answered from memory at once) or fetch (may wait on a disk or a program, within its deadline)');
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(domain ?? '')) throw new Error('--domain must be lowercase-kebab, as `work-status`');
  if (!/^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/.test(name ?? '')) throw new Error('--name must be snake_case of two words or more, its subject first, as `worktree_notes`');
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

/** Where the domain is, or will be: `isNew` when nothing lists its operations yet. */
function place(root, domain, belongsTo) {
  const known = domains(root).find((one) => one.id === domain);
  if (known) return known;
  const at = (crate, folder) => ({ id: domain, crate, folder, list: `${folder}/operations.rs`, operations: `${folder}/operations`, isNew: true });
  const app = `${APP}/${snake(domain)}`;
  const moduleFile = [`${app}.rs`, `${app}/mod.rs`].find((file) => existsSync(path.join(root, file)));
  if (moduleFile) return { ...at('ontology-atlas', app), moduleFile };
  if (existsSync(path.join(root, 'src-tauri/crates', domain))) throw new Error(`crate \`${domain}\` is there and lists no operation: it is no domain of the catalogue`);
  const stated = statedDomains(root);
  if (!stated.includes(belongsTo)) throw new Error(`no domain is named \`${domain}\`: a new one starts as a crate. Add --belongs-to=<one of ${stated.join(', ')}>`);
  return { ...at(domain, `src-tauri/crates/${domain}/src`), belongsTo };
}

/** The list of a domain with one more operation: its modules, its `use` line and its registration. */
function withOperation(list, modules, use, line) {
  const own = [...list.matchAll(/^mod (\w+);$/gm)].map((match) => match[1]).join('|');
  const uses = new RegExp(`^(?:pub\\([a-z]+\\) )?use (?:${own})::[^;]+;$`, 'gm');
  const used = list.search(uses) >= 0 ? afterLast(list, uses, [use]) : list.replace(/^(?:pub(?:\([a-z]+\))? )?fn register\(/m, (head) => `${use}\n\n${head}`);
  return insideFunction(afterLast(used, /^mod \w+;$/gm, modules), 'fn register(', [line]);
}

/** What a domain with no operation yet needs once. */
function firstOfDomain(root, at) {
  const read = (file) => readFileSync(path.join(root, file), 'utf8');
  const template = (file) => read(`${TEMPLATES}/new_domain/${file}`).replaceAll('the-crate', at.crate).replaceAll('the-domain', at.id).replaceAll('TheDomain', pascal(at.id)).replaceAll('belongs-to', at.belongsTo ?? '');
  const crate = snake(at.id);
  const isCrate = !at.moduleFile;
  const own = (text) => (isCrate ? text : text.replaceAll(/^pub (fn|struct)/gm, 'pub(crate) $1'));
  const types = template('generated_types_tests.rs');
  const creates = [
    { path: at.list, text: own(template('operations.rs')) },
    { path: `${at.folder}/reads.rs`, text: own(template('reads.rs')) },
    {
      path: `${at.operations}/generated_types_tests.rs`,
      // The app crate may use the standard library's files, so there it has nothing to expect.
      text: isCrate ? types : types.replace(/#!\[expect\([^]*?\)\]\n\n/, '').replace('.join("../../..")', '.join("..")'),
    },
  ];
  const registration = isCrate ? `    ${crate}::register(catalogue, &${crate}::Reads);` : `    ${crate}::operations::register(catalogue, &${crate}::reads::Reads);`;
  const edits = [
    { path: `${APP}/lib.rs`, lines: [registration], into: (text) => insideFunction(text, 'fn register_operations', [registration]) },
    {
      path: CLIENT,
      lines: [`import type { ${pascal(at.id)}Operations } from '@/${CONTRACT.slice('src/'.length)}/${at.id}';`, `type Operations = … & ${pascal(at.id)}Operations;`],
      into: (text) =>
        afterLast(text, /^import type .*$/gm, [`import type { ${pascal(at.id)}Operations } from '@/${CONTRACT.slice('src/'.length)}/${at.id}';`]).replace(/^type Operations = (.*);$/m, `type Operations = $1 & ${pascal(at.id)}Operations;`),
    },
  ];
  if (!isCrate) {
    const lines = ['pub(crate) mod operations;', 'pub(crate) mod reads;'];
    edits.push({ path: at.moduleFile, lines, into: (text) => afterLast(text, /^(?:pub(?:\([a-z]+\))? )?mod \w+;$/gm, lines, /^use [^;]+;$/gm) });
    return { creates, edits };
  }
  const folder = `src-tauri/crates/${at.id}`;
  creates.push(
    { path: `${folder}/Cargo.toml`, text: template('Cargo.toml.txt') },
    { path: `${folder}/clippy.toml`, text: read('src-tauri/crates/confined-files/tests/family_clippy.toml') },
    { path: `${at.folder}/lib.rs`, text: template('lib.rs') },
  );
  const member = `  "crates/${at.id}",`;
  const dependency = `${at.id} = { path = "crates/${at.id}" }`;
  const row = `    ("${at.id}", &["act-door", "atlas-contract", "serde"]),`;
  edits.push(
    {
      path: 'src-tauri/Cargo.toml',
      lines: [member, dependency],
      into: (text) => afterLast(afterLast(text, /^ {2}"crates\/[\w-]+",$/gm, [member]), /^[\w-]+ = \{ path = "crates\/[^}]*\}$/gm, [dependency]),
    },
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
  return { creates, edits };
}

/** The type the domain's operations are answered by, its path from the crate's root and its name in `register`. */
function readerOf(list, at) {
  const [, argument, type] = /fn register\(\s*catalogue: [^,]+,\s*(\w+): &(\w+)/.exec(list) ?? [];
  const from = type && new RegExp(`^use ((?:\\w+::)+)${type};$`, 'm').exec(list)?.[1];
  if (!from) throw new Error(`${at.list}: \`register\` takes no reader this can read: \`fn register(catalogue: &mut CatalogueBuilder, reads: &Reads)\` with a \`use\` line for its type`);
  const module = at.crate === 'ontology-atlas' ? `crate::${snake(at.id)}::` : 'crate::';
  return { argument, type, path: `${from.replace(/^super::/, module)}${type}` };
}

const stub = (file, name) => `#[test]
fn ${name}() {
    panic!(
        "[R-TEST-13] \`${file}\` still holds the scaffold's stub \`${name}\`: write it, or say in the pull request why it does not apply"
    );
}
`;

/**
 * Everything `ask` writes: new files with their text, and the lines added to files that are there.
 * It reads the repository and changes nothing.
 */
export function plan(ask, root = ROOT) {
  const { isMoved } = checkAsk(root, ask);
  const { domain, kind, name, summary } = ask;
  const at = place(root, domain, ask['belongs-to']);
  const first = at.isNew ? firstOfDomain(root, at) : { creates: [], edits: [] };
  const listed = (file) => first.creates.find((one) => one.path === file)?.text ?? readFileSync(path.join(root, file), 'utf8');
  const reader = readerOf(listed(at.list), at);
  const type = pascal(name);
  const template = readFileSync(path.join(root, `${TEMPLATES}/new_${kind}.rs`), 'utf8');
  const written = {
    path: `${at.operations}/${name}.rs`,
    text: template.replaceAll('crate::the_domain::TheDomain', reader.path).replaceAll('TheDomain', reader.type).replaceAll(`New${pascal(kind)}`, type).replaceAll(`new_${kind}`, name).replace('What it answers.', () => rustText(summary)),
  };
  const tests = { path: `${at.operations}/${name}_tests.rs`, text: ['answers_what_it_is_asked', 'has_a_test_for_each_failure'].map((rest) => stub(`${name}_tests.rs`, `${name}_${rest}`)).join('\n') };
  const modules = [`mod ${name};`, '#[cfg(test)]', `mod ${name}_tests;`];
  const use = `use ${name}::${type};`;
  const line = `    catalogue.${kind}::<${type}>(${reader.argument}.clone());`;
  const typed = `        .${kind}::<${type}>()`;
  const edits = [
    {
      path: at.list,
      lines: [...modules, use, line],
      into: (text) => withOperation(text, modules, use, line),
    },
    { path: `${at.operations}/generated_types_tests.rs`, lines: [typed], into: (text) => insideFunction(text, 'fn page_types()', [typed]) },
  ];
  // A file this makes is written once, with its lines in it.
  const made = first.creates.map((one) => ({ ...one, text: edits.filter((edit) => edit.path === one.path).reduce((text, edit) => edit.into(text), one.text) }));
  const isMade = (file) => made.some((one) => one.path === file);
  return {
    creates: [written, tests, ...made],
    edits: [...edits.filter((edit) => !isMade(edit.path)), ...first.edits],
    generated: [`${CONTRACT}/${at.id}.ts`, ...(at.belongsTo ? ['src-tauri/Cargo.lock', 'docs/ARCHITECTURE.md'] : [])],
    crate: at.crate,
    isNewCrate: Boolean(at.belongsTo),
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

export function write(made, root = ROOT) {
  const edited = made.edits.map((edit) => ({ path: edit.path, text: edit.into(readFileSync(path.join(root, edit.path), 'utf8')) }));
  const there = made.creates.find((file) => existsSync(path.join(root, file.path)));
  if (there) throw new Error(`${there.path} is there already`);
  for (const file of made.creates) {
    mkdirSync(path.dirname(path.join(root, file.path)), { recursive: true });
    writeFileSync(path.join(root, file.path), file.text, { flag: 'wx' });
  }
  for (const file of edited) writeFileSync(path.join(root, file.path), file.text);
}

const MANIFEST = ['--manifest-path', 'src-tauri/Cargo.toml'];

/** The cargo runs that lay the files out and write what is generated from them. */
function generate(made) {
  const run = (args, env = {}) => {
    const ended = spawnSync('cargo', args, { cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 1 << 26 });
    if (ended.status !== 0) throw new Error(`the files are written, and \`cargo ${args.join(' ')}\` failed:\n${ended.error?.message ?? ended.stderr.split('\n').filter((line) => !/^\s*Compiling/.test(line)).join('\n')}${ended.stdout ?? ''}`);
  };
  run(['fmt', ...MANIFEST, '-p', made.crate]);
  run(['test', ...MANIFEST, '-p', made.crate, '--lib', 'generated_types'], { ATLAS_WRITE_CONTRACT: '1' });
  if (made.isNewCrate) run(['test', ...MANIFEST, '-p', 'confined-files', '--test', 'family_boundary', 'the_register'], { ATLAS_WRITE_REGISTER: '1' });
}

function main(argv) {
  const ask = {};
  for (const arg of argv) {
    const [, key, value] = /^--(domain|kind|name|summary|belongs-to|dry-run)(?:=(.*))?$/s.exec(arg) ?? [];
    if (!key || (key === 'dry-run') !== (value === undefined)) throw new Error(`unknown argument: ${arg}. Usage: pnpm operation:new -- --domain=<domain> --kind=query|fetch --name=<name> --summary='<one sentence.>' [--belongs-to=<domain of the architecture>] [--dry-run]`);
    ask[key] = value ?? true;
  }
  const made = plan(ask);
  if (!ask['dry-run']) {
    write(made);
    generate(made);
  }
  console.log(listed(made));
  if (ask['dry-run']) return;
  const [operation, tests] = made.creates;
  console.log(`
Next:
  1. ${operation.path}: the fields it takes, what it answers${ask.kind === 'fetch' ? ', its deadline' : ''} and its body. A failure of its own is an enum that implements \`FailureCode\`, with a sentence in each messages/<locale>/failures.json.
  2. ${tests.path}: two stubs that fail until you write them.
  3. pnpm catalogue:check -- --write, then pnpm rust:test -p ${made.crate} ${ask.name}${made.isMoved ? `
  4. \`${ask.name}\` is a command today: take it and its line off the handler list of ${APP}/lib.rs, and lower ${LISTS}.` : ''}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main(process.argv.slice(2).filter((arg) => arg !== '--'));
  } catch (error) {
    console.error(`[operation:new] ${error.message}`);
    process.exit(1);
  }
}
