import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { collectRuns, formatReport, summarizeTurns } from './harness-token-report.mjs';

const turn = (id, read, write, output) => JSON.stringify({
  type: 'assistant',
  message: { id, usage: { input_tokens: 1, cache_read_input_tokens: read, cache_creation_input_tokens: write, output_tokens: output } },
});

test('counts one response once even when each content block is logged separately', async () => {
  const summary = await summarizeTurns([
    turn('a', 100, 10, 1), turn('a', 100, 10, 40), turn('a', 100, 10, 40),
    JSON.stringify({ type: 'user', message: { content: 'usage of the tool' } }),
    turn('b', 300, 5, 7),
  ]);
  assert.deepEqual(summary, { turns: 2, context: 417, cacheRead: 400, cacheWrite: 15, output: 47, maxContext: 306, startContext: 111, model: null, cost: NaN, leadMessages: 0 });
});

test('reads lead and subagent transcripts of matching projects inside the date range', async () => {
  const root = mkdtempSync(join(tmpdir(), 'atlas-tokens-'));
  const put = (path, text) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  try {
    put('-repo-main/s1.jsonl', turn('a', 900, 0, 1));
    put('-repo-main/s1/subagents/agent-x.jsonl', [turn('a', 50, 0, 1), turn('b', 250, 0, 1)].join('\n'));
    put('-repo-main/s1/subagents/agent-x.meta.json', JSON.stringify({ agentType: 'bug-fixer', description: 'Fix a flake' }));
    put('-repo-main/old.jsonl', turn('a', 5, 0, 1));
    utimesSync(join(root, '-repo-main/old.jsonl'), new Date('2020-01-01'), new Date('2020-01-01'));
    put('-other/s2.jsonl', turn('a', 5, 0, 1));
    const runs = await collectRuns({ projectsDir: root, match: 'repo', sinceMs: Date.parse('2024-01-01') });
    assert.deepEqual(runs.map((run) => [run.type, run.turns, run.description]).sort(), [['bug-fixer', 2, 'Fix a flake'], ['lead', 1, '']]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('counts an agent-teams teammate apart from the lead and attaches it to the lead session', async () => {
  const root = mkdtempSync(join(tmpdir(), 'atlas-tokens-'));
  const put = (path, lines) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), lines.join('\n'));
  };
  const inTeam = (line) => JSON.stringify({ ...JSON.parse(line), teamName: 'session-7b1990d3', agentName: 'reviewer' });
  try {
    put('-repo/7b1990d3-aaaa.jsonl', [turn('a', 900, 0, 1)]);
    put('-repo/7b1990d3-aaaa/subagents/agent-x.jsonl', [turn('a', 50, 0, 1)]);
    put('-repo/7b1990d3-aaaa/subagents/agent-x.meta.json', [JSON.stringify({ agentType: 'bug-fixer' })]);
    put('-repo/b49f6eb5-bbbb.jsonl', [
      JSON.stringify({ type: 'agent-setting', agentSetting: 'code-reviewer', sessionId: 'b49f6eb5-bbbb' }),
      inTeam(turn('a', 200, 0, 1)), inTeam(turn('b', 300, 0, 1)),
    ]);
    const runs = await collectRuns({ projectsDir: root, match: 'repo', sinceMs: Date.parse('2024-01-01') });
    assert.deepEqual(runs.map((run) => [run.kind, run.type, run.session, run.turns]).sort(), [
      ['lead', 'lead', '7b1990d3-aaaa', 1],
      ['subagent', 'bug-fixer', '7b1990d3-aaaa', 1],
      ['teammate', 'teammate:code-reviewer', '7b1990d3-aaaa', 2],
    ]);
    assert.ok(formatReport(runs, { window: null, caps: {} }).some((line) => line.startsWith('agent teams: 1 teammates under 1 lead sessions')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('compares builders by model: what a run cost and how often the lead wrote after the brief', async () => {
  const reply = (id, model, usage) => JSON.stringify({ type: 'assistant', message: { id, model, usage } });
  const fromLead = JSON.stringify({ type: 'user', origin: { kind: 'coordinator' }, message: { content: 'one thing has to change' } });
  const notice = JSON.stringify({ type: 'user', origin: { kind: 'task-notification' }, message: { content: 'a task of the coordinator ended' } });
  const usage = { input_tokens: 100_000, cache_read_input_tokens: 1_000_000, cache_creation_input_tokens: 300_000, cache_creation: { ephemeral_1h_input_tokens: 100_000 }, output_tokens: 10_000 };
  const sonnet = await summarizeTurns([reply('a', 'claude-sonnet-5-6', usage), fromLead, notice, reply('b', '<synthetic>', { output_tokens: 0 })]);
  const opus = await summarizeTurns([reply('a', 'claude-opus-5-6', usage)]);
  assert.deepEqual([sonnet.model, sonnet.cost.toFixed(2), sonnet.leadMessages], ['sonnet', '1.30', 1]);
  assert.deepEqual([opus.model, opus.cost.toFixed(2), opus.leadMessages], ['opus', '2.60', 0]);
  const lines = formatReport([sonnet, opus].map((run) => ({ ...run, type: 'implementer' })), { window: null, caps: {} });
  assert.ok(lines.includes('implementer on sonnet: 1 runs, $1.30 at the median, $1 in all, 1.0 messages from the lead a run after the brief'));
});

test('counts runs that grew past the compaction window or ran over their turn cap', () => {
  const run = (type, turns, maxContext) => ({ type, turns, maxContext, context: turns * 1000, output: 1, startContext: 10, description: '' });
  const lines = formatReport([run('bug-fixer', 300, 900_000), run('bug-fixer', 20, 150_000), run('lead', 50, 210_000)], { window: 200_000, caps: { 'bug-fixer': 250 } });
  assert.ok(lines.includes('window 200K: 1 runs grew past it (largest 900K)'));
  assert.ok(lines.includes("turn caps: 1 runs over their type's maxTurns"));
});
