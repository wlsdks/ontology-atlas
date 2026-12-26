/**
 * The catalogue as the page reads it: every operation of the generated files in
 * `src/shared/contract/`, which a test holds equal to the Rust types (T5), and the domains that
 * declare them.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';

import { areaCrates, isAreaManifest } from '../lib/area-crates.mjs';

export const CONTRACT = 'src/shared/contract';
/** Of a feature that can leave whole, whose folder in the page is `folder`. */
const featureContract = (folder) => `src/features/${folder}/contract.ts`;

const APP = 'src-tauri/src';
const CRATES = 'src-tauri/crates';

/** The homes a domain can have. `module` is what an operation's file writes before a name of it. */
export const appModule = (id) => ({ id, crate: 'ontology-atlas', module: `crate::${id.replaceAll('-', '_')}::`, ...filesIn(`${APP}/${id.replaceAll('-', '_')}`) });
/** A part of an app module `of` that holds operations of its own. */
const partOfModule = (of, id) => ({ id, crate: 'ontology-atlas', module: `crate::${of.replaceAll('-', '_')}::${id.replaceAll('-', '_')}::`, ...filesIn(`${APP}/${of.replaceAll('-', '_')}/${id.replaceAll('-', '_')}`) });
export const composition = (id) => ({ id, crate: 'ontology-atlas', module: `crate::compositions::${id.replaceAll('-', '_')}::`, ...filesIn(`${APP}/compositions/${id.replaceAll('-', '_')}`) });
export const feature = (id) => ({ id, crate: 'ontology-atlas', module: `crate::features::${id.replaceAll('-', '_')}::`, contract: featureContract(id), ...filesIn(`${APP}/features/${id.replaceAll('-', '_')}`) });
/** A module `id` of the crate `crate`, cut from the app with others, that holds operations of its own. */
const partOfCrate = (crate, id, inside = []) => {
  const steps = [...inside, id].map((step) => step.replaceAll('-', '_'));
  return { id, crate, module: `crate::${steps.join('::')}::`, ...filesIn(`${CRATES}/${crate}/src/${steps.join('/')}`) };
};
/** The modules of a crate and the modules of those: `conversations` stands in `acp` of `agent-hosting`. */
const partsWithin = (crate, folders) =>
  folders(`${CRATES}/${crate}/src`).flatMap((of) => [partOfCrate(crate, of), ...folders(`${CRATES}/${crate}/src/${of.replaceAll('-', '_')}`).map((id) => partOfCrate(crate, id, [of]))]);
export const ownCrate = (id, crate = id) => ({ id, crate, module: 'crate::', ...filesIn(`${CRATES}/${crate}/src`) });

const filesIn = (folder) => ({ folder, list: `${folder}/operations.rs`, operations: `${folder}/operations` });

/** The crate cut from the app whose commands a change of `domain` joins: the crate or its domain has that name. */
export const commandsOf = (root, domain) =>
  areaCrates(root).filter((name) => existsSync(path.join(root, CRATES, name, 'src/commands.rs'))).find((name) => name === domain || areaDomain(root, name) === domain);

/** The domain of a crate cut from the app, whose operations keep the domain's name: `vault` of `granted-vault`. The file they generate has it. */
function areaDomain(root, name) {
  const folder = path.join(root, CRATES, name);
  const read = (file) => (existsSync(path.join(folder, file)) ? readFileSync(path.join(folder, file), 'utf8') : '');
  if (!isAreaManifest(read('Cargo.toml'))) return undefined;
  return /"src\/shared\/contract\/([\w-]+)\.ts"/.exec(read('src/operations/generated_types_tests.rs'))?.[1];
}

/** Where the code of each domain with an operation is: a module or a part of one, a composition or a feature of the app crate, a crate, or a module of one cut from the app. */
export function domains(root) {
  const folders = (parent) =>
    existsSync(path.join(root, parent)) ? readdirSync(path.join(root, parent), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name.replaceAll('_', '-')) : [];
  const modules = folders(APP);
  const parts = modules.filter((of) => of !== 'compositions' && of !== 'features').flatMap((of) => folders(`${APP}/${of.replaceAll('-', '_')}`).map((id) => partOfModule(of, id)));
  const partsOfCrates = areaCrates(root).flatMap((name) => partsWithin(name, folders));
  return [...modules.map(appModule), ...parts, ...folders(`${APP}/compositions`).map(composition), ...folders(`${APP}/features`).map(feature), ...folders(CRATES).map((name) => ownCrate(areaDomain(root, name) ?? name, name)), ...partsOfCrates].filter((domain) => existsSync(path.join(root, domain.list)));
}

/** The folders whose operations stand in the generated file of `domain`: its own, and of each crate its test asks for its list. */
function foldersWrittenBy(root, { operations }) {
  const test = path.join(root, operations, 'generated_types_tests.rs');
  const asked = existsSync(test) ? [...readFileSync(test, 'utf8').matchAll(/\b(\w+)::operations::with_listed\(/g)] : [];
  return [operations, ...asked.map(([, name]) => `${CRATES}/${name.replaceAll('_', '-')}/src/operations`)];
}

/** The domain whose generated file holds the operations of `domain`: itself, or the one whose test asks for its list. */
export function writerOf(root, domain) {
  const others = existsSync(path.join(root, domain.operations, 'generated_types_tests.rs')) ? [] : domains(root);
  return others.find((other) => foldersWrittenBy(root, other).slice(1).includes(domain.operations)) ?? featureOver(root, domain) ?? domain;
}

/** The feature of the app whose one file hands on the operations of the crate of its name. */
function featureOver(root, { id, crate, contract }) {
  const file = path.join(root, `${APP}/features/${id.replaceAll('-', '_')}.rs`);
  if (contract || !existsSync(file)) return undefined;
  return readFileSync(file, 'utf8').includes(`::${crate.replaceAll('-', '_')}::operations;`) ? feature(id) : undefined;
}

/** The words of a union of words: `'a' | 'b'`, `'a'` alone, or none in `never`. */
const wordsOf = (type) => (ts.isUnionTypeNode(type) ? type.types.flatMap(wordsOf) : ts.isLiteralTypeNode(type) ? [type.literal.text] : []);

/** What answers more than once: an act's offer and each target it changed, a stream's present and each item. */
const OUTPUTS = { act: ['shown', 'did'], stream: ['snapshot', 'item'] };

/** The types and the operations one generated file declares, and the command that writes it. */
function readFile(text) {
  const source = ts.createSourceFile('contract.ts', text, ts.ScriptTarget.Latest, true);
  const types = new Map();
  const operations = [];
  // A feature's file declares its operations inside the module they join.
  const statements = source.statements.flatMap((one) => (ts.isModuleDeclaration(one) ? [...one.body.statements] : [one]));
  for (const statement of statements) {
    if (ts.isTypeAliasDeclaration(statement)) types.set(statement.name.text, statement.type);
    if (!ts.isInterfaceDeclaration(statement)) continue;
    for (const member of statement.members) {
      const part = (name) => member.type.members.find((one) => one.name.getText() === name).type;
      const kind = part('kind').literal.text;
      operations.push({
        name: member.name.getText(),
        summary: ts.getJSDocCommentsAndTags(member).map((doc) => ts.getTextOfJSDocComment(doc.comment)).join(' '),
        kind,
        input: part('input'),
        outputs: (OUTPUTS[kind] ?? ['output']).map(part),
        codes: wordsOf(part('code')),
      });
    }
  }
  return { types, operations, doorCodes: types.has('DoorCode') ? wordsOf(types.get('DoorCode')) : [], command: /^\/\/ `(.+)`\.$/m.exec(text)?.[1] };
}

/** Every field under `node`, through the types it names: O(nodes), each type read once. */
function fieldsUnder(node, types) {
  const fields = new Set();
  const seen = new Set();
  const visit = (at) => {
    if (ts.isPropertySignature(at)) fields.add(at.name.text);
    if (ts.isTypeReferenceNode(at)) {
      const name = at.typeName.getText();
      if (types.has(name) && !seen.has(name)) {
        seen.add(name);
        visit(types.get(name));
      }
    }
    ts.forEachChild(at, visit);
  };
  visit(node);
  return [...fields];
}

/** The generated files, each with the command its head names. */
export function contractFiles(root) {
  const shared = readdirSync(path.join(root, CONTRACT)).filter((file) => file.endsWith('.ts')).map((file) => ({ file: `${CONTRACT}/${file}`, id: path.basename(file, '.ts') }));
  const pageFeatures = path.join(root, 'src/features');
  const ofFeatures = (existsSync(pageFeatures) ? readdirSync(pageFeatures) : []).map((id) => ({ file: featureContract(id), id })).filter(({ file }) => existsSync(path.join(root, file)));
  return [...shared, ...ofFeatures].sort((one, other) => (one.file < other.file ? -1 : 1)).map((one) => ({ ...one, ...readFile(readFileSync(path.join(root, one.file), 'utf8')) }));
}

/** Every operation with the fields it takes and answers and the file it is written in. */
export function operationsOf(root) {
  const files = contractFiles(root);
  const everyType = files.flatMap((file) => [...file.types]);
  const places = new Map(domains(root).map((domain) => [domain.id, domain]));
  return files.flatMap(({ file: contract, id, operations, types: own }) => {
    // Two files may each have a type of one name; a file's own is the one it means.
    const types = new Map([...everyType, ...own]);
    const place = places.get(id);
    if (operations.length > 0 && !place) throw new Error(`${contract} has operations and no domain \`${id}\` lists any: delete the file, or name it for its domain`);
    const folders = place ? foldersWrittenBy(root, place) : [];
    return operations.map(({ name, summary, kind, input, outputs }) => ({
      name,
      summary,
      kind,
      domain: id,
      takes: fieldsUnder(input, types),
      answers: [...new Set(outputs.flatMap((output) => fieldsUnder(output, types)))],
      input: input.getText(),
      output: outputs.map((output) => output.getText()).join(', then '),
      file: `${folders.find((folder) => existsSync(path.join(root, folder, `${name}.rs`))) ?? place.operations}/${name}.rs`,
    }));
  });
}
