import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { operationsOf } from './contract.mjs';
import { find } from './find.mjs';
import { plantedRepository } from './planted-repository.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const planted = plantedRepository();
after(planted.remove);

it('finds an operation by its name, its summary, a field it takes or one it answers', () => {
  const names = (...words) => find(operationsOf(planted.root), words).map(({ name }) => name);
  assert.deepEqual(names('shelf_books'), ['shelf_books']);
  assert.deepEqual(names('their order'), ['shelf_books']);
  assert.deepEqual(names('shelfPath'), ['shelf_books']);
  assert.deepEqual(names('due ms'), ['shelf_books'], 'a field of a type its answer names');
  assert.deepEqual(names('shelf', 'no-such-word'), []);
  assert.deepEqual(names('shelf').sort(), ['room_seats', 'shelf_books']);
});

it('names the file an operation of a composition is written in', () => {
  const seats = operationsOf(planted.root).find(({ name }) => name === 'room_seats');
  assert.equal(seats.file, 'src-tauri/src/compositions/reading_room/operations/room_seats.rs');
});

it('reads what the offer of an act shows and what its changes did', () => {
  const file = path.join(planted.root, 'src/shared/contract/shelf-facts.ts');
  const before = readFileSync(file, 'utf8');
  const row = "shelf_tidy: { kind: 'act'; input: null; shown: { misplaced: string }; did: { movedTo: string }; code: 'shelf-gone' };";
  writeFileSync(file, `${before}\ndeclare module '@/shared/lib/atlas-client/call' {\n  interface Acts {\n    /** Puts each book back. */\n    ${row}\n  }\n}\n`);
  const [tidy, ...others] = find(operationsOf(planted.root), ['misplaced', 'moved', 'to']);
  writeFileSync(file, before);
  assert.deepEqual([tidy.name, tidy.kind, tidy.answers, others.length], ['shelf_tidy', 'act', ['misplaced', 'movedTo'], 0]);
});

it('names a file that is there for each operation of the app', () => {
  const operations = operationsOf(ROOT);
  assert.ok(operations.length > 0, 'no operation read');
  for (const { name, file } of operations) assert.match(readFileSync(path.join(ROOT, file), 'utf8'), new RegExp(`"${name}"`));
});

it('refuses a generated file no domain writes', () => {
  const file = path.join(planted.root, 'src/shared/contract/gone-domain.ts');
  writeFileSync(file, planted.read('src/shared/contract/shelf-facts.ts'));
  assert.throws(() => operationsOf(planted.root), /gone-domain\.ts has operations and no domain `gone-domain` lists any/);
});
