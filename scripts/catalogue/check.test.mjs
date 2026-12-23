import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { BUILT, commands } from './check.mjs';
import { contractFiles } from './contract.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

it('is checked with the crate of every generated file, and written by the command it names', () => {
  const files = contractFiles(ROOT);
  const planned = commands(files, false);
  for (const crate of ['atlas-contract', 'ontology-atlas']) assert.ok(planned.at(-1).args.includes(crate), crate);
  assert.equal(commands(files, true).length, planned.length + files.length);
  assert.throws(() => commands([{ file: 'src/shared/contract/hand.ts' }], false), /^Error: \[T5\] src\/shared\/contract\/hand\.ts names no command/);
  assert.throws(() => commands([], false), /no generated file/);
});

it('names tests that are there, because a filter that finds none says nothing', () => {
  const sources = [
    ...['atlas-contract/tests/generated_types.rs', 'act-door/tests/operation_templates/new_domain/generated_types_tests.rs'].map((file) => `src-tauri/crates/${file}`),
    ...['work_status/operations/generated_types_tests.rs', 'transports/page/tests.rs', 'lib.rs'].map((file) => `src-tauri/src/${file}`),
  ].map((file) => readFileSync(path.join(ROOT, file), 'utf8'));
  const names = [...BUILT.matchAll(/test\((\w+)/g)].map((match) => match[1]);
  assert.equal(names.length, 4);
  for (const name of names) assert.ok(sources.some((text) => new RegExp(`(?:fn|mod) ${name}`).test(text)), name);
  for (const text of sources.slice(0, 3)) assert.match(text, /fn the_committed_typescript_matches_the_rust_types/);
});
