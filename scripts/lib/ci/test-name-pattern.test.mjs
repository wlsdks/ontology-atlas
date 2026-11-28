import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { readNodeTestNamePattern } from './test-name-pattern.mjs';

describe('test name pattern helper', () => {
  it('reads node --test-name-pattern from split and equals forms', () => {
    assert.equal(readNodeTestNamePattern(['--test-name-pattern', 'mcp-verify']), 'mcp-verify');
    assert.equal(readNodeTestNamePattern(['--test-name-pattern=README first exploration']), 'README first exploration');
    assert.equal(readNodeTestNamePattern(['--watch']), null);
  });

  it('does not treat the next option as a split test-name-pattern value', () => {
    assert.equal(readNodeTestNamePattern(['--test-name-pattern', '--test-timeout', '1000']), null);
  });
});
