import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { LeftRunning } from '@/shared/contract/task-asks';
import { writeAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';
import { standinTalk } from '@/tests/helpers/standin-talk';

import type { UseTalkSessionOptions } from '../held-session';
import { forgetRememberedChoices, keepChosenInTalk } from '../session-choices/remembered-choices';
import { modelsTold } from './models-told';
import type { TalkWire } from './talk-contract';
import { openInputOf } from './talk-open';
import { useTalkSession } from './use-talk-session';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: () => true, Channel: class {} }));
vi.mock('use-intl', () => ({ useLocale: () => 'en' }));
afterEach(() => {
  cleanup();
  modelsTold.forget();
  forgetRememberedChoices();
  writeAskBeforeEveryWrite(false);
});

async function codex(options: Partial<UseTalkSessionOptions> = {}, talk = standinTalk()) {
  const props = { runtimeId: 'codex-acp', runtimeLabel: 'Codex', vaultRoot: '/vault', ...options } as UseTalkSessionOptions;
  const hook = renderHook(() => useTalkSession(props, talk.wire));
  await act(async () => hook.result.current.start());
  return { talk, now: () => hook.result.current };
}

describe('a conversation with Codex', () => {
  it('opens Codex with the settings of the person: no model named and no instructions of its own', async () => {
    const { talk, now } = await codex();
    expect(now().choices.models.map(({ id }) => id)).toEqual(['the-persons']);
    await act(async () => { void now().send('Write it down'); });
    await waitFor(() => expect(talk.did.opened).toHaveLength(1));
    expect(talk.did.opened[0]).toMatchObject({ program: 'codex', model: null, instructions: '', message: 'Write it down' });
  });

  const offered = { models: [{ id: 'luna', name: 'Luna', efforts: ['low', 'high'] }, { id: 'small', name: 'Small', efforts: ['low'] }], answers: { id: 'luna', name: 'Luna', efforts: ['low', 'high'] }, standsIn: { wanted: 'astra', id: 'luna', name: 'Luna' } };

  it('offers the models of the account it is signed in with, and opens with the one that was picked', async () => {
    const talk = standinTalk();
    talk.next.models = offered;
    const asked = vi.spyOn(talk.wire, 'models');
    const { now } = await codex({}, talk);
    expect(asked, 'a panel that is only looked at starts nothing').not.toHaveBeenCalled();
    await act(async () => now().talk.readModels());
    await waitFor(() => expect(now().choices.models.map(({ id }) => id)).toEqual(['the-persons', 'luna', 'small']));
    await act(async () => now().chooseModel('astra'));
    expect(now().choices.currentModelId).toBe('the-persons');
    await act(async () => now().chooseModel('small'));
    await act(async () => { void now().send('Write it down'); });
    await waitFor(() => expect(talk.did.opened[0]).toMatchObject({ model: 'small' }));
    expect(now().events.filter(({ kind }) => kind === 'notice')).toEqual([]);
  });

  it('thinks only as long as the chosen model can', async () => {
    const talk = standinTalk();
    talk.next.models = offered;
    const { now } = await codex({}, talk);
    await act(async () => now().talk.readModels());
    await waitFor(() => expect(now().choices.efforts).toEqual(['low', 'high']));
    await act(async () => now().chooseEffort('high'));
    await act(async () => now().chooseModel('small'));
    expect([now().choices.currentEffort, now().choices.efforts]).toEqual([null, ['low']]);
    await act(async () => now().chooseEffort('low'));
    await act(async () => { void now().send('Write it down'); });
    await waitFor(() => expect(talk.did.opened[0]).toMatchObject({ model: 'small', effort: 'low' }));
  });

  it('says once which model answers in the place of one the account lacks, and shows that one as chosen', async () => {
    const talk = standinTalk();
    talk.next.models = offered;
    talk.next.open = { kind: 'opened', terminal: 'terminal-1', fixCommands: null, hand: { kind: 'none' }, standsIn: offered.standsIn };
    const { now } = await codex({}, talk);
    await act(async () => { void now().send('Write it down'); });
    await waitFor(() => expect(now().events).toContainEqual(expect.objectContaining({ text: 'model-stands-in', detail: 'astra', model: 'Luna' })));
    expect(now().choices.currentModelId).toBe('luna');
  });

  it('goes on with the model it ran with, until its account is known to lack that one', async () => {
    const talk = standinTalk();
    talk.next.models = offered;
    talk.keep('c-6', {}, { program: 'codex' });
    keepChosenInTalk('c-6', { model: 'astra', effort: 'low', hasRun: true });
    const { now } = await codex({ rememberChoices: true, resumeLatest: true }, talk);
    expect([now().sessionId, now().choices.currentModelId, now().choices.currentEffort]).toEqual(['c-6', 'astra', 'low']);
    await act(async () => now().talk.readModels());
    expect([now().choices.currentModelId, now().choices.currentEffort]).toEqual(['the-persons', 'low']);
  });

  it('opens nothing for a screen with rules of its own, or for a fix, and gives the words back', async () => {
    for (const options of [{ systemPromptAppendix: 'Cite every page.' }, { fixId: 'fix-1' }]) {
      const { talk, now } = await codex(options);
      let sent = true;
      await act(async () => { sent = await now().send('Write it down'); });
      expect(sent).toBe(false);
      expect(talk.did.opened).toEqual([]);
      expect(now().error).toContain('needs-claude-code');
    }
  });

  it('is opened as itself and never as Claude Code', async () => {
    const { talk, now } = await codex();
    await act(async () => { void now().send('Write it down'); });
    await waitFor(() => expect(talk.did.opened).toHaveLength(1));
    expect(openInputOf(talk.did.opened[0]!).program).toBe('codex');
  });

  it('takes up the latest conversation of its own program alone', async () => {
    const talk = standinTalk();
    talk.keep('of-claude', {});
    const { now } = await codex({ resumeLatest: true }, talk);
    expect(now().sessionId).not.toBe('of-claude');
    expect(talk.did.shown).toEqual([]);
    cleanup();
    talk.keep('of-codex', {}, { program: 'codex' });
    await codex({ resumeLatest: true }, talk);
    expect(talk.did.shown).toEqual(['of-codex']);
  });

  /** One whose first turn is over, at rest. */
  async function atRest(options: Parameters<typeof codex>[0] = {}) {
    const { talk, now } = await codex(options);
    let first!: Promise<boolean>;
    await act(async () => { first = now().send('Write it down'); });
    await waitFor(() => expect(talk.did.opened).toHaveLength(1));
    await act(async () => { talk.begin('Write it down', 'at-the-start'); });
    await act(async () => { talk.finish(); await first; });
    return { talk, now };
  }
  const noticesOf = (now: () => ReturnType<typeof useTalkSession>) => now().events.flatMap((event) => (event.kind === 'notice' ? [event.text] : []));

  it('starts again for a message with another limit, with the same words, and says so', async () => {
    const { talk, now } = await atRest();
    talk.next.send = { kind: 'needs-new-start' };
    let second!: Promise<boolean>;
    await act(async () => { second = now().send('Now look only'); });
    await waitFor(() => expect(talk.did.opened).toHaveLength(2));
    expect(talk.did.ended, 'no second one runs beside it').toEqual(['terminal-1']);
    expect(talk.did.order.slice(-2)).toEqual(['end', 'open']);
    expect(talk.did.opened[1]).toMatchObject({ message: 'Now look only', limit: talk.did.sent[0]!.limit, conversation: { kind: 'goes-on', opened: talk.did.opened[0]!.id } });
    await act(async () => { talk.begin('Now look only', 'at-the-start'); });
    await act(async () => { talk.finish(); });
    expect(await second).toBe(true);
    expect(noticesOf(now)).toEqual(['talk-began-again']);
    expect(now().events.filter((event) => event.kind === 'user')).toHaveLength(2);
  });

  it.each([
    ['what it left running', { kind: 'commands', names: ['pnpm dev'] }, [[true]]],
    ['what may have run', { kind: 'not-known' }, [[false]]],
    ['nothing where nothing ran', { kind: 'nothing' }, []],
  ] as const)('says that another start ended %s', async (_, left, said) => {
    const onWorkEnded = vi.fn();
    const { talk, now } = await atRest({ onWorkEnded });
    talk.next.leftRunning = left as unknown as LeftRunning;
    talk.next.send = { kind: 'needs-new-start' };
    await act(async () => { void now().send('Now look only'); });
    await waitFor(() => expect(talk.did.opened).toHaveLength(2));
    expect(onWorkEnded.mock.calls).toEqual(said);
  });

  it('says what a stricter limit ended with its agent, which nobody can ask about later', async () => {
    const onWorkEnded = vi.fn();
    const { talk } = await atRest({ onWorkEnded });
    talk.next.isHeld = { kind: 'from-its-next-start', ended: { kind: 'commands', names: ['pnpm dev'] } };
    await act(async () => writeAskBeforeEveryWrite(true));
    await waitFor(() => expect(onWorkEnded.mock.calls).toEqual([[true]]));
  });

  it('starts nothing again for a message that was stopped meanwhile', async () => {
    const { talk, now } = await atRest();
    let answer!: (became: { kind: 'needs-new-start' }) => void;
    talk.next.send = new Promise((resolve) => { answer = resolve; });
    const giveBack = vi.fn();
    let second!: Promise<boolean>;
    await act(async () => { second = now().send('Now look only', undefined, undefined, undefined, giveBack); });
    await act(async () => { now().stopTurn(); });
    await act(async () => { answer({ kind: 'needs-new-start' }); await second; });
    expect(talk.did.opened).toHaveLength(1);
    expect(giveBack).toHaveBeenCalledWith('box');
  });

  it('stops a turn it began by itself without a failure where a stricter limit ended it', async () => {
    const { talk, now } = await atRest();
    await act(async () => { talk.begin('Said there', 'elsewhere'); });
    expect(now().status).toBe('thinking');
    let answer!: (held: Awaited<ReturnType<TalkWire['hold']>>) => void;
    talk.next.isHeld = new Promise((resolve) => { answer = resolve; });
    await act(async () => writeAskBeforeEveryWrite(true));
    await act(async () => { talk.tell({ kind: 'stands', stands: 'ended' }); });
    await act(async () => { answer({ kind: 'from-its-next-start', ended: { kind: 'nothing' } }); });
    await waitFor(() => expect(now().status).toBe('ready'));
    expect(now().error).toBeNull();
  });

  it('gives the words back where that start is refused', async () => {
    const { talk, now } = await atRest();
    talk.next.send = { kind: 'needs-new-start' };
    talk.next.open = { kind: 'refused', why: 'talk-open-did-not-start' };
    const giveBack = vi.fn();
    let isSent = true;
    await act(async () => { isSent = await now().send('Now look only', undefined, undefined, undefined, giveBack); });
    expect(isSent).toBe(false);
    expect(giveBack).toHaveBeenCalledWith('box');
  });

  it('leaves a queued message with whoever wrote it where only a new start takes it', async () => {
    const { talk, now } = await atRest();
    talk.next.send = { kind: 'needs-new-start' };
    let isTaken = true;
    await act(async () => { isTaken = await now().talk.queue('And the rest'); });
    expect(isTaken).toBe(false);
    expect(now().talk.waiting).toEqual([]);
  });

  it.each([['before', true], ['after', false]])('stops its turn without a failure where a stricter limit ended it, told %s the answer', async (_, isToldFirst) => {
    const { talk, now } = await codex();
    await act(async () => { void now().send('Write it down'); });
    await waitFor(() => expect(talk.did.opened).toHaveLength(1));
    await act(async () => { talk.begin('Write it down', 'at-the-start'); });
    let answer!: (held: Awaited<ReturnType<TalkWire['hold']>>) => void;
    talk.next.isHeld = new Promise((resolve) => { answer = resolve; });
    await act(async () => writeAskBeforeEveryWrite(true));
    if (isToldFirst) await act(async () => { talk.tell({ kind: 'stands', stands: 'ended' }); });
    await act(async () => { answer({ kind: 'from-its-next-start', ended: { kind: 'nothing' } }); });
    await waitFor(() => expect(now().status).toBe('ready'));
    expect(now().error).toBeNull();
    expect(noticesOf(now)).toContain('allow-taken-back');
    expect(talk.did.held).toHaveLength(1);
    await act(async () => { void now().send('Go on'); });
    await waitFor(() => expect(talk.did.opened).toHaveLength(2));
    expect(talk.did.opened[1]).toMatchObject({ limitOfTalk: 'asks-each-write', conversation: { kind: 'goes-on' } });
  });
});
