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

describe('a pull request read while the connection drops', () => {
  const dropped = new Error('gh pr view 7 failed: Post "https://api.github.com/graphql": dial tcp 192.0.2.1:443: connect: operation timed out');
  const readPr = (answers) => {
    const waited = [];
    const run = () => {
      const answer = answers.length > 1 ? answers.shift() : answers[0];
      if (answer instanceof Error) throw answer;
      return answer;
    };
    return { waited, read: () => createGithub('owner/repo', run, (seconds) => waited.push(seconds)).readPr(7) };
  };

  it('is asked for again, and stops when the connection stays away', () => {
    const back = readPr([dropped, dropped, '{"number":7}']);
    assert.deepEqual(back.read(), { number: 7 });
    assert.deepEqual(back.waited, [5, 15]);
    const gone = readPr([dropped]);
    assert.throws(gone.read, /dial tcp/);
    assert.equal(gone.waited.length, 4);
  });

  it('is not asked for again when GitHub answered', () => {
    const refused = readPr([new Error('gh pr view 7 failed: Could not resolve to a PullRequest')]);
    assert.throws(refused.read, /Could not resolve/);
    assert.deepEqual(refused.waited, []);
  });
});
