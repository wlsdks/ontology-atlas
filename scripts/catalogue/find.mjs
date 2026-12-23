#!/usr/bin/env node
// Finds an operation of the app's catalogue and says where it is written.
//
//   pnpm catalogue:find -- load memory      # every word in a name, a summary or a field
//   pnpm catalogue:find                     # all of them
//
// It reads the generated files of `src/shared/contract/`, so it needs no build.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { operationsOf } from './contract.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** `repositoryPath`, `repository_path` and `repository path` are the same words. */
const words = (text) => text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[^\p{L}\p{N}]+/gu, ' ').toLowerCase();

/** The operations that hold every word asked for, each with the fields that hold one. */
export function find(operations, asked) {
  const wanted = asked.flatMap((word) => words(word).split(' ').filter(Boolean));
  return operations.flatMap((operation) => {
    const fields = [...new Set([...operation.takes, ...operation.answers])];
    const text = words([operation.name, operation.summary, operation.domain, operation.input, operation.output, ...fields].join(' '));
    if (!wanted.every((word) => text.includes(word))) return [];
    return [{ ...operation, fields: fields.filter((field) => wanted.some((word) => words(field).includes(word))) }];
  });
}

export function shown({ name, kind, domain, summary, takes, output, fields, file }, isAsked) {
  return [
    `${name}  (${kind}, ${domain})`,
    `  ${summary}`,
    ...(isAsked
      ? [`  takes ${takes.join(', ') || 'nothing'}; answers ${output}`, ...(fields.length > 0 ? [`  fields found: ${fields.join(', ')}`] : []), `  ${file}`]
      : []),
  ].join('\n');
}

/** Commands not in the catalogue yet: the old handler list still answers them. */
function oldCommands(root, asked) {
  const list = /^commands = \[([^\]]*)\]/m.exec(readFileSync(path.join(root, 'src-tauri/shrinking-lists.toml'), 'utf8'))?.[1] ?? '';
  const wanted = asked.flatMap((word) => words(word).split(' ').filter(Boolean));
  return [...list.matchAll(/"(\w+)"/g)].map((match) => match[1]).filter((name) => wanted.every((word) => words(name).includes(word)));
}

function main(asked) {
  const operations = operationsOf(ROOT);
  if (operations.length === 0) throw new Error('src/shared/contract/ holds no operation');
  const found = find(operations, asked);
  for (const operation of found) console.log(shown(operation, asked.length > 0));
  const old = asked.length > 0 ? oldCommands(ROOT, asked) : [];
  if (old.length > 0) console.log(`Not in the catalogue yet, answered by the handler list of src-tauri/src/lib.rs: ${old.join(', ')}`);
  if (found.length + old.length === 0) console.log(`No operation or command holds ${asked.join(' and ')}. \`pnpm catalogue:find\` prints all ${operations.length} operations.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main(process.argv.slice(2).filter((arg) => arg !== '--'));
  } catch (error) {
    console.error(`[catalogue:find] ${error.message}`);
    process.exit(1);
  }
}
