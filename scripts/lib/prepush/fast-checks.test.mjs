import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { untrackedInputs } from './fast-checks.mjs';

describe('the untracked files that refuse a push', () => {
  it('counts a workflow or a hook the pushed HEAD lacks, since the drift gate reads both', () => {
    assert.deepEqual(
      untrackedInputs(['.github/workflows/new.yml', '.githooks/pre-push.local', '.github/actions/a/action.yml']),
      ['.github/workflows/new.yml', '.githooks/pre-push.local', '.github/actions/a/action.yml'],
    );
  });

  it('keeps the source folders and leaves other untracked files alone', () => {
    assert.deepEqual(
      untrackedInputs(['src/a.ts', 'scripts/b.mjs', 'notes.md', 'docs/x.md', '.githubx/y', '.github']),
      ['src/a.ts', 'scripts/b.mjs'],
    );
  });
});
