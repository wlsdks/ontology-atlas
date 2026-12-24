/**
 * The catalogue as the page reads it: every operation of the generated files in
 * `src/shared/contract/`, which a test holds equal to the Rust types (T5), and the domains that
 * declare them.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';

export const CONTRACT = 'src/shared/contract';

const APP = 'src-tauri/src';
const CRATES = 'src-tauri/crates';

/** The three homes a domain can have. `module` is what an operation's file writes before a name of it. */
export const appModule = (id) => ({ id, crate: 'ontology-atlas', module: `crate::${id.replaceAll('-', '_')}::`, ...filesIn(`${APP}/${id.replaceAll('-', '_')}`) });
export const composition = (id) => ({ id, crate: 'ontology-atlas', module: `crate::compositions::${id.replaceAll('-', '_')}::`, ...filesIn(`${APP}/compositions/${id.replaceAll('-', '_')}`) });
export const ownCrate = (id) => ({ id, crate: id, module: 'crate::', ...filesIn(`${CRATES}/${id}/src`) });

const filesIn = (folder) => ({ folder, list: `${folder}/operations.rs`, operations: `${folder}/operations` });

/** Where the code of each domain with an operation is: a module or a composition of the app crate, or a crate. */
export function domains(root) {
  const folders = (parent) =>
    existsSync(path.join(root, parent)) ? readdirSync(path.join(root, parent), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name.replaceAll('_', '-')) : [];
  return [...folders(APP).map(appModule), ...folders(`${APP}/compositions`).map(composition), ...folders(CRATES).map(ownCrate)].filter((domain) => existsSync(path.join(root, domain.list)));
}

/** The words of a union of words: `'a' | 'b'`, `'a'` alone, or none in `never`. */
const wordsOf = (type) => (ts.isUnionTypeNode(type) ? type.types.flatMap(wordsOf) : ts.isLiteralTypeNode(type) ? [type.literal.text] : []);

/** The types and the operations one generated file declares, and the command that writes it. */
function readFile(text) {
  const source = ts.createSourceFile('contract.ts', text, ts.ScriptTarget.Latest, true);
  const types = new Map();
  const operations = [];
  for (const statement of source.statements) {
    if (ts.isTypeAliasDeclaration(statement)) types.set(statement.name.text, statement.type);
    if (!ts.isInterfaceDeclaration(statement)) continue;
    for (const member of statement.members) {
      const part = (name) => member.type.members.find((one) => one.name.getText() === name).type;
      operations.push({
        name: member.name.getText(),
        summary: ts.getJSDocCommentsAndTags(member).map((doc) => ts.getTextOfJSDocComment(doc.comment)).join(' '),
        kind: part('kind').literal.text,
        input: part('input'),
        output: part('output'),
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
  return readdirSync(path.join(root, CONTRACT))
    .filter((file) => file.endsWith('.ts'))
    .sort()
    .map((file) => ({ file: `${CONTRACT}/${file}`, id: path.basename(file, '.ts'), ...readFile(readFileSync(path.join(root, CONTRACT, file), 'utf8')) }));
}

/** Every operation with the fields it takes and answers and the file it is written in. */
export function operationsOf(root) {
  const files = contractFiles(root);
  const types = new Map(files.flatMap((file) => [...file.types]));
  const places = new Map(domains(root).map((domain) => [domain.id, domain]));
  return files.flatMap(({ file: contract, id, operations }) => {
    const place = places.get(id);
    if (operations.length > 0 && !place) throw new Error(`${contract} has operations and no domain \`${id}\` lists any: delete the file, or name it for its domain`);
    return operations.map(({ name, summary, kind, input, output }) => ({
      name,
      summary,
      kind,
      domain: id,
      takes: fieldsUnder(input, types),
      answers: fieldsUnder(output, types),
      input: input.getText(),
      output: output.getText(),
      file: `${place.operations}/${name}.rs`,
    }));
  });
}
