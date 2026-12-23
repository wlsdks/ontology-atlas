import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { operationsOf } from './contract.mjs';
import { find } from './find.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe('what the catalogue says', () => {
  const operations = operationsOf(ROOT);

  it('finds an operation by its name, its summary, a field it takes or one it answers', () => {
    assert.ok(operations.length > 0, 'no operation read');
    const names = (...words) => find(operations, words).map(({ name }) => name);
    assert.deepEqual(names('work_status_fingerprint'), ['work_status_fingerprint']);
    assert.deepEqual(names('ten seconds'), ['work_status_file_pulse']);
    assert.deepEqual(names('stepStartsMs'), ['work_status_load']);
    assert.ok(names('memoryTotalBytes').includes('work_status_load'));
    assert.deepEqual(names('load', 'no-such-word'), []);
    assert.equal(names().length, operations.length);
  });

  it('names the file each operation is written in', () => {
    for (const { name, file } of operations) assert.match(readFileSync(path.join(ROOT, file), 'utf8'), new RegExp(`"${name}"`));
  });
});
