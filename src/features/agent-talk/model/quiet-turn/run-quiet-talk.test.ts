import { afterEach, describe, expect, it, vi } from 'vitest';

import { did, lineOf, saidOf, turnOf } from '@/shared/lib/agent-chat/talk/talk.fixture';

import { standinTalk } from '../../../../../tests/helpers/standin-talk';
import type { TalkOpened } from '../talk/talk-contract';
import { AGENT_EXITED } from '../trouble/talk-trouble';
import { HEARD_WITHIN_MS } from '../talk/run-unseen-talk';
import { runQuietTalk } from './run-quiet-talk';
import type { QuietTurnEnd } from './run-quiet-talk';

const settled = () => vi.waitFor(() => undefined);

async function asked(talk = standinTalk()) {
  const lines: string[] = [];
  const ends: QuietTurnEnd[] = [];
  const controller = new AbortController();
  const over = runQuietTalk({ folder: '/shop', prompt: 'Answer these' }, {
    onDownload: () => undefined, onAnswering: () => undefined, onDiagnostic: () => undefined,
    onLine: (line) => lines.push(line), onEnd: (end) => ends.push(end),
  }, controller.signal, talk.wire);
  await settled();
  return { talk, lines, ends, over, stop: () => controller.abort() };
}
async function working() {
  const run = await asked();
  run.talk.begin('Answer these', 'at-the-start');
  return run;
}
const grows = (text: string) => ({ kind: 'words', text, shown: null, told: null, heard: { kind: 'growing' } }) as const;

afterEach(() => void vi.useRealTimers());

describe('a quiet turn in a terminal', () => {
  it('opens a new Claude Code without a tool, a server or an instruction', async () => {
    const { talk } = await working();
    expect(talk.did.opened).toEqual([expect.objectContaining({
      folder: '/shop', message: 'Answer these', run: { kind: 'without-tools' }, conversation: { kind: 'new' }, servers: [], instructions: '',
    })]);
  });

  it('hands over each line once it is whole, and ends the terminal with the first answer', async () => {
    const { talk, lines, ends, over } = await working();
    talk.add('a', grows('{"id":1}\n\n{"i'));
    expect(lines).toEqual(['{"id":1}']);
    talk.tell({ kind: 'grew', id: 'a', text: 'd":2}' });
    expect(lines).toHaveLength(1);
    talk.finish();
    await over;
    expect(lines).toEqual(['{"id":1}', '{"id":2}']);
    expect(ends).toEqual([{ outcome: 'finished' }]);
    expect(talk.did.ended).toEqual(['terminal-1']);
  });

  it('ends at once where it uses a tool all the same, and takes nothing it says from there on', async () => {
    const { talk, lines, ends, over } = await working();
    talk.add('s', did({ tool: 'Read' }, 'runs'));
    talk.add('a', saidOf('{"id":1}'));
    await over;
    expect(ends).toEqual([{ outcome: 'failed', error: 'quiet-turn-used-a-tool' }]);
    expect(lines).toEqual([]);
    expect(talk.did.ended).toEqual(['terminal-1']);
  });

  it('takes nothing of an answer that is first seen with a tool in it', async () => {
    const { talk, lines, over } = await asked();
    talk.snapshot({ hears: 'yes', stands: 'works', turns: [turnOf('one')], lines: [lineOf('s', did({ tool: 'Read' })), lineOf('a', saidOf('{"id":1}'))] });
    await over;
    expect(lines).toEqual([]);
  });

  it.each([
    ['its turn was stopped in the terminal', { kind: 'stopped' }, 'answer-cut-short:cancelled'],
    ['Claude Code reports a usage limit', { kind: 'failed', by: 'rate-limit' }, 'Claude Code reported a usage limit.'],
  ] as const)('fails where %s', async (_, how, error) => {
    const { talk, ends, over } = await working();
    talk.finish(how);
    await over;
    expect(ends).toEqual([{ outcome: 'failed', error }]);
  });

  it('is no whole answer where a part of its words was not heard', async () => {
    const { talk, lines, ends, over } = await working();
    talk.add('a', { kind: 'words', text: '{"id":1', shown: null, told: null, heard: { kind: 'not-whole', behind: ['3}'] } });
    talk.finish();
    await over;
    expect(ends).toEqual([{ outcome: 'failed', error: 'answer-cut-short:not-heard-whole' }]);
    expect(lines).toEqual([]);
  });

  it('says so where Claude Code reports nothing, as it does while it asks something first', async () => {
    vi.useFakeTimers();
    const { talk, ends, over } = await asked();
    await vi.advanceTimersByTimeAsync(HEARD_WITHIN_MS);
    await over;
    expect(ends).toEqual([{ outcome: 'failed', error: 'talk-open:not-begun-not-heard' }]);
    expect(talk.did.ended).toEqual(['terminal-1']);
  });

  it('ends where it asks something that only its terminal shows', async () => {
    const { talk, ends, over } = await working();
    talk.tell({ kind: 'stands', stands: 'asks-elsewhere' });
    await over;
    expect(ends).toEqual([{ outcome: 'failed', error: 'quiet-turn-asks-in-the-terminal' }]);
    expect(talk.did.ended).toEqual(['terminal-1']);
  });

  it('works on however long the answer takes once it was heard', async () => {
    vi.useFakeTimers();
    const { talk, ends } = await working();
    await vi.advanceTimersByTimeAsync(HEARD_WITHIN_MS * 4);
    expect(ends).toEqual([]);
    expect(talk.did.ended).toEqual([]);
  });

  it('ends its terminal when the person stops it, and tells no failure', async () => {
    const { talk, ends, over, stop } = await working();
    stop();
    await over;
    expect(ends).toEqual([{ outcome: 'stopped' }]);
    expect(talk.did.ended).toEqual(['terminal-1']);
  });

  it('ends a terminal that opens only after the person stopped it', async () => {
    const talk = standinTalk();
    let opens!: (opened: TalkOpened) => void;
    talk.next.open = new Promise((resolve) => { opens = resolve; });
    const { ends, over, stop } = await asked(talk);
    stop();
    opens({ kind: 'opened', terminal: 'late', fixCommands: null, hand: { kind: 'none' }, standsIn: null });
    await over;
    expect(ends).toEqual([{ outcome: 'stopped' }]);
    expect(talk.did.ended).toEqual(['late']);
  });

  it('asks for the same opening again where its answer was lost', async () => {
    const talk = standinTalk();
    talk.next.open = { kind: 'unknown' };
    await asked(talk);
    await vi.waitFor(() => expect(talk.did.opened).toHaveLength(2));
    expect(new Set(talk.did.opened.map(({ id }) => id)).size).toBe(1);
  });

  it('fails where Atlas refuses to open it, or loses sight of it', async () => {
    const talk = standinTalk();
    talk.next.open = { kind: 'refused', why: 'talk-open-too-many' };
    const refused = await asked(talk);
    await refused.over;
    expect(refused.ends).toEqual([{ outcome: 'failed', error: 'talk-open:talk-open-too-many' }]);
    const lost = await working();
    lost.talk.lose();
    await lost.over;
    expect(lost.ends).toEqual([{ outcome: 'failed', error: AGENT_EXITED }]);
  });
});
