import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { repositoryFiles } from '../../tests/helpers/repository-files.ts';
import { areaCrates } from '../lib/area-crates.mjs';
import { BUILT, commands } from './check.mjs';
import { contractFiles, domains, writerOf } from './contract.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const file = (name, command) => ({ file: `src/shared/contract/${name}.ts`, command });
const writes = (crate, target) => `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ${crate} ${target} generated_types`;

it('tests the crate of every generated file, and writes each by the command it names, once', () => {
  const files = [file('shelf-facts', writes('ontology-atlas', '--lib')), file('reading-room', writes('ontology-atlas', '--lib')), file('desk-care', writes('desk-care', '--lib'))];
  const planned = commands(files, false);
  for (const crate of ['desk-care', 'ontology-atlas']) assert.ok(planned.at(-1).args.includes(crate), crate);
  assert.equal(commands(files, true).length, planned.length + 2);
  const own = commands(files, false, true);
  assert.deepEqual(own, planned.filter(({ args }) => !args.includes('structure_rules') && !args.includes('vitest')));
  assert.equal(own.length, planned.length - 2);
  assert.throws(() => commands([file('hand')], false), /^Error: \[T5\] src\/shared\/contract\/hand\.ts names no command/);
  assert.throws(() => commands([], false), /no generated file/);
});

it('names tests that are there, because a filter that finds none says nothing', () => {
  assert.ok(commands(contractFiles(ROOT), false).length > 0);
  const rust = ['src-tauri/src', ...areaCrates(ROOT).map((name) => `src-tauri/crates/${name}/src`)]
    .flatMap((folder) => repositoryFiles(folder))
    .filter((name) => name.endsWith('.rs'))
    .map((name) => readFileSync(path.join(ROOT, name), 'utf8'))
    .join('\n');
  const names = [...BUILT.matchAll(/test\((\w+)/g)].map((match) => match[1]);
  assert.ok(names.length > 1);
  for (const name of names) assert.match(rust, new RegExp(`(?:fn|mod) ${name}`));
  const listed = domains(ROOT);
  assert.ok(listed.length > 0, 'no domain read');
  for (const { operations, contract } of listed.map((domain) => writerOf(ROOT, domain))) assert.match(readFileSync(path.join(ROOT, contract ? 'src-tauri/src/features' : operations, 'generated_types_tests.rs'), 'utf8'), /fn the_committed_typescript_matches_the_rust_types/);
});
