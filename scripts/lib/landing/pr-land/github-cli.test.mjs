import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createGithub, protectionFrom, readOutcome } from './github-cli.mjs';

describe('the jobs of a workflow run', () => {
  it('are asked for on the latest attempt, or on every one, with when each was queued', () => {
    const asked = [];
    const github = createGithub('owner/repo', (args) => (asked.push(args), 'null'));
    assert.equal(github.listRunJobs(7), null, 'a list longer than the page reads as unreadable');
    github.listRunJobs(7, { everyAttempt: true });
    assert.deepEqual(asked.map((args) => /filter=(\w+)/.exec(args[1])[1]), ['latest', 'all']);
    assert.match(asked[1][3], /total_count.*completed_at/);
  });
});

describe('what a gh reply means', () => {
  it('tells a ref that is absent from a request that did not happen', () => {
    assert.deepEqual(readOutcome({ failed: true, output: 'gh: Not Found (HTTP 404)' }), { value: null, failure: null });
    assert.equal(readOutcome({ failed: true, output: '{"message":"API rate limit exceeded for user ID 1"}' }).failure.reason, 'rate-limited');
    assert.equal(readOutcome({ failed: true, output: 'dial tcp: lookup api.github.com: no such host' }).failure.reason, 'unreachable');
    assert.deepEqual(readOutcome('{"object":{"sha":"abc"}}').value, { object: { sha: 'abc' } });
  });

  it('never lets a failed read accuse main of having no gate', () => {
    assert.equal(protectionFrom(readOutcome({ failed: true, output: 'API rate limit exceeded' })).contexts, null);
    assert.equal(protectionFrom(readOutcome({ failed: true, output: 'gh: Not Found (HTTP 404)' })).contexts, null);
    assert.deepEqual(protectionFrom(readOutcome('{"contexts":["Unit · Contract"]}')).contexts, ['Unit · Contract']);
  });
});
