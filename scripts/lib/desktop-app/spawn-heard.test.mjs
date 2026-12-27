import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';

import { spawnHeard } from './spawn-heard.mjs';

test('a program that turns its back on sockets is heard', async () => {
  const says = `
    const { fstatSync, writeSync } = require('node:fs');
    for (const [to, word] of [[1, 'out'], [2, 'err']]) if (!fstatSync(to).isSocket()) writeSync(to, word);
  `;
  const { child, stdout, stderr } = spawnHeard(process.execPath, ['-e', says], {});
  await once(child, 'exit');
  assert.deepEqual([stdout(), stderr()], ['out', 'err']);
});
