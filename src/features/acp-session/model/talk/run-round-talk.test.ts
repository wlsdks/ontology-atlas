import { describe, expect, it, vi } from 'vitest';

import { did, saidOf } from '@/shared/lib/agent-chat/talk/talk.fixture';

import { standinTalk } from '../../../../../tests/helpers/standin-talk';
import { VAULT_MCP_SERVER_NAME } from '../runtime-wiring/vault-mcp-server';
import { runRoundTalk, type RoundCall } from './run-round-talk';

const SOURCES = `mcp__${VAULT_MCP_SERVER_NAME}__analyze_repo_structure`;

async function working() {
  const talk = standinTalk();
  const calls: RoundCall[] = [];
  const stop = new AbortController();
  const over = runRoundTalk(
    { folder: '/vault', brief: 'Look at the wiki', locale: 'en', servers: [{ folder: '/vault', name: 'tracker', line: 'digest' }], mayChange: 'pages' },
    { reads: [SOURCES], onCall: (call) => calls.push(call) }, stop.signal, talk.wire,
  );
  await vi.waitFor(() => expect(talk.did.opened).toHaveLength(1));
  await vi.waitFor(() => undefined);
  talk.begin('Look at the wiki', 'at-the-start');
  return { talk, calls, over, stop: () => stop.abort() };
}

describe('the turn of a round in a terminal', () => {
  it('opens a new conversation that Rust holds to what the round may change, with its connectors alone', async () => {
    const { talk } = await working();
    expect(talk.did.opened[0]).toMatchObject({ message: 'Look at the wiki', run: { kind: 'of-a-round', mayChange: 'pages' }, conversation: { kind: 'new' }, servers: [{ name: 'tracker' }] });
  });

  it('tells each call once it is over, and one that was cut off as unsure', async () => {
    const { talk, calls, over, stop } = await working();
    talk.add('a', did({ tool: 'Edit', does: 'change', files: ['wiki/a.md'] }));
    talk.add('b', did({ tool: 'Write', does: 'change', files: ['notes/b.md'] }, 'refused'));
    talk.add('c', did({ tool: 'Write', does: 'change', files: ['wiki/c.md'] }, 'runs'));
    expect(calls.map(({ files, became }) => [files[0], became])).toEqual([['wiki/a.md', 'done'], ['notes/b.md', 'refused']]);
    stop();
    const end = await over;
    expect(calls.at(-1)).toMatchObject({ files: ['wiki/c.md'], became: 'unsure' });
    expect(end.isWhole).toBe(false);
    expect(talk.did.ended).toEqual(['terminal-1']);
  });

  it('answers a question with no, since nobody sees it', async () => {
    const { talk } = await working();
    talk.ask('q', { kind: 'command', command: 'ls', description: null, inBackground: false, limitMs: null, others: [] });
    expect(talk.answersTo('q')).toEqual(['refuse']);
  });

  it('ends where the question stands only in the terminal', async () => {
    const { talk, over } = await working();
    talk.tell({ kind: 'stands', stands: 'asks-elsewhere' });
    expect(await over).toMatchObject({ isWhole: false, error: 'round-asks-in-the-terminal' });
    expect(talk.did.ended).toEqual(['terminal-1']);
  });

  it('gives its last words, and what the wanted calls were given, before the terminal ends', async () => {
    const { talk, over } = await working();
    talk.next.step.set('s', { given: { kind: 'tool', name: 'x', fields: [{ name: 'sourceReads', value: '[{"path":"a.ts"}]' }] }, returned: null });
    talk.add('s', did({ tool: 'mcp__random__analyze_repo_structure', isAtlas: true, does: 'read' }));
    talk.add('w1', saidOf('First'));
    talk.add('w2', saidOf('Two pages are stale.'));
    talk.finish();
    expect(await over).toEqual({ isWhole: true, error: null, answer: 'Two pages are stale.', given: [{ sourceReads: [{ path: 'a.ts' }] }] });
  });
});
