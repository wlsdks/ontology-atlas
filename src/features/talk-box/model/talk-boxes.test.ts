import { expect, it, vi } from 'vitest';

import type { SentMessage, SentState, TalkLine, TalkStanding, TalkView } from '@/shared/contract/task-asks';

import { createTalkBoxes, type SendBecame, type StopBecame } from './talk-boxes';

type Heard = Pick<TalkView, 'sending' | 'stands' | 'lines'>;
const sentAs = (kind: SentState, id = '1', text = 'Fix it'): SentMessage => ({ id, text: kind.kind === 'sent' ? '' : text, state: kind });
const SENT_AT = Date.parse('2026-12-26T10:00:00.000Z');
const personLine = (text: string, afterMs: number): TalkLine => ({ id: `line ${text} ${afterMs}`, turn: null, saidAt: new Date(SENT_AT + afterMs).toISOString(), body: { kind: 'person', text, added: null, written: 'elsewhere' } });
const LEFT: SentState = { kind: 'not-entered', why: 'person-typed' };

/** A conversation the test tells, and acts whose ends it gives. */
function scene(first: Partial<Heard> = {}) {
  let ids = 0;
  const kept = new Map<string, string>([['left', 'From before']]);
  const [held, sent] = [new Map<string, boolean>(), [] as { terminal: string; id: string; text: string }[]];
  const sends: ((became: SendBecame) => void)[] = [];
  const stops: ((became: StopBecame) => void)[] = [];
  const boxes = createTalkBoxes({
    send: (message) => new Promise((end) => { sent.push(message); sends.push(end); }),
    stop: () => new Promise((end) => { stops.push(end); }),
    newId: () => String((ids += 1)),
    now: () => SENT_AT,
    hold: (key, holds) => held.set(key, holds),
    unsent: { read: (key) => kept.get(key) ?? '', keep: (key, words) => kept.set(key, words) },
  });
  let talk: Heard = { sending: null, stands: 'no-turn', lines: [], ...first };
  const listeners = new Set<() => void>();
  const source = { subscribe: (listener: () => void) => { listeners.add(listener); return () => void listeners.delete(listener); }, read: () => ({ talk }) };
  return {
    boxes, held, kept, sent, sends, stops,
    now: () => boxes.read('task'),
    follow: (terminal = 'a') => boxes.follow('task', terminal, source),
    tell(change: Partial<Heard>) { talk = { ...talk, ...change }; listeners.forEach((listener) => listener()); },
    write: (text: string) => boxes.write('task', text),
    send: (terminal = 'a') => boxes.send('task', terminal),
  };
}

/** `Fix it`, sent and answered so. */
async function sentScene(became: SendBecame, first: Partial<Heard> = {}) {
  const at = scene(first);
  at.follow();
  at.write('Fix it');
  const answer = at.send();
  at.sends[0]!(became);
  return { ...at, answer: await answer };
}

it('hands a message over once, out of the box and shown until the conversation has it', async () => {
  const at = scene();
  at.follow();
  at.write('Fix it');
  void at.send();
  expect(at.sent).toEqual([{ terminal: 'a', id: '1', text: 'Fix it', limit: 'follows' }]);
  expect([at.now().draft, at.now().outgoing?.text]).toEqual(['', 'Fix it']);
  at.tell({ sending: sentAs({ kind: 'typing' }) });
  expect(at.now().outgoing).toBeNull();
});

it('hands nothing over that is empty, and no second one while the first has no answer', async () => {
  const at = scene();
  at.write('  \n');
  expect(await at.send()).toBeNull();
  at.write('One');
  void at.send();
  at.write('Two');
  await at.send();
  expect(at.sent).toHaveLength(1);
  expect(at.now()).toMatchObject({ draft: 'Two', notice: { is: 'refused', code: 'talk-send-busy' } });
});

it('gives a refused message back at once, before the words written since', async () => {
  const at = scene();
  at.write('Fix it');
  const answer = at.send();
  at.write('And the mail');
  at.sends[0]!({ kind: 'refused', code: 'talk-send-half-typed' });
  await answer;
  expect(at.now()).toMatchObject({ draft: 'Fix it\n\nAnd the mail', outgoing: null, notice: { is: 'refused', what: 'send', code: 'talk-send-half-typed' } });
});

it('gives back what only a new start of its program would take, as this box starts none', async () => {
  const at = await sentScene({ kind: 'needs-new-start' });
  expect(at.now()).toMatchObject({ draft: 'Fix it', outgoing: null, notice: { is: 'refused', what: 'send' } });
});

it('leaves a command to the terminal, and nothing of it here', async () => {
  const at = await sentScene({ kind: 'typed-only' });
  expect(at.answer).toBe('typed-only');
  expect(at.now()).toMatchObject({ draft: '', outgoing: null, left: null, notice: null });
});

it('leaves a message that was never entered out of the box for as long as it may stand in the terminal', async () => {
  const at = await sentScene({ kind: 'not-entered', why: 'person-typed' });
  at.write('Written since');
  at.tell({ stands: 'answered' });
  expect(at.now().left, 'the conversation has not told of it yet').toMatchObject({ text: 'Fix it', isGone: false });
  at.tell({ sending: sentAs(LEFT) });
  expect(at.now()).toMatchObject({ draft: 'Written since', left: { text: 'Fix it', isGone: false } });
});

it('takes nothing of what another task passed on into the box, neither while it stands in the line nor after', () => {
  const at = scene();
  at.follow();
  at.write('Mine');
  at.tell({ sending: sentAs({ kind: 'not-entered', why: 'left-to-the-person' }) });
  expect(at.now()).toMatchObject({ draft: 'Mine', left: null });
  at.tell({ sending: null });
  expect(at.now()).toMatchObject({ draft: 'Mine', left: null });
});

it('gives no message back that left the terminal, as the person may have entered it there and the agent says it back only later', async () => {
  const at = await sentScene({ kind: 'not-entered', why: 'person-typed' }, { stands: 'works', lines: [personLine('Fix it', -60_000)] });
  at.tell({ sending: sentAs(LEFT) });
  at.tell({ sending: null });
  expect(at.now()).toMatchObject({ draft: '', left: { text: 'Fix it', isGone: true }, notice: null });
  at.tell({ lines: [personLine('Fix it', -60_000), personLine('Fix\u00a0it ', 9_000)] });
  expect(at.now(), 'a line has it').toMatchObject({ draft: '', left: null });
});

it('shows it no more once the next message goes out', async () => {
  const at = await sentScene({ kind: 'not-entered', why: 'person-typed' });
  at.tell({ sending: sentAs(LEFT) });
  at.tell({ sending: null });
  at.write('Next');
  void at.send();
  expect(at.now()).toMatchObject({ outgoing: { text: 'Next' }, left: null });
});

it('takes the answer to the press that comes after the line is clear for what is known already', async () => {
  const at = scene();
  at.follow();
  at.write('Fix it');
  const answer = at.send();
  at.tell({ sending: sentAs(LEFT) });
  at.tell({ sending: null });
  at.sends[0]!({ kind: 'not-entered', why: 'person-typed' });
  await answer;
  expect(at.now()).toMatchObject({ draft: '', left: { isGone: true } });
});

it('gives nothing back that the person entered by hand', async () => {
  const at = await sentScene({ kind: 'not-entered', why: 'person-typed' });
  at.tell({ sending: sentAs(LEFT) });
  at.tell({ sending: sentAs({ kind: 'sent' }) });
  at.tell({ sending: null });
  expect(at.now()).toMatchObject({ draft: '', left: null });
});

it('gives nothing back that may have arrived', async () => {
  for (const became of [{ kind: 'entered' }, { kind: 'unknown' }] as const) {
    const at = await sentScene(became);
    at.tell({ sending: sentAs({ kind: 'not-told' }) });
    at.tell({ stands: 'ended' });
    at.tell({ sending: null });
    expect(at.now().draft).toBe('');
  }
});

it('says that nobody can tell where the answer to the press was lost', async () => {
  expect((await sentScene({ kind: 'unknown' })).now().outgoing).toMatchObject({ id: '1', text: 'Fix it', is: 'not-told' });
});

it('gives it back once, before the words written since, when the agent ended with it in the line, though the conversation goes on showing it', async () => {
  const at = await sentScene({ kind: 'not-entered', why: 'gone' });
  at.write('Written since');
  at.tell({ sending: sentAs(LEFT) });
  at.tell({ stands: 'ended' });
  at.follow();
  expect(at.now()).toMatchObject({ draft: 'Fix it\n\nWritten since', left: null, notice: { is: 'returned', why: 'person-typed' } });
});

it('finds on coming back what went on without it', async () => {
  const at = scene();
  const leave = at.follow();
  at.write('Fix it');
  const answer = at.send();
  leave();
  at.sends[0]!({ kind: 'not-entered', why: 'asks' });
  await answer;
  at.follow();
  expect(at.now(), 'whether it was entered meanwhile is not known').toMatchObject({ draft: '', left: { isGone: true } });

  const other = await sentScene({ kind: 'entered' });
  expect(other.now().outgoing?.is).toBe('taken');
  other.follow();
  expect(other.now().outgoing, 'a line has it by then').toBeNull();
});

it('takes a refusal of the moment back as the agent does something else, and any other one as the person writes or looks', async () => {
  const refused = async (code: string) => sentScene({ kind: 'refused', code });
  const stands: Partial<{ stands: TalkStanding }> = { stands: 'works' };
  for (const [code, stays] of [['talk-send-agent-asks', false], ['talk-send-half-typed', true]] as const) {
    const at = await refused(code);
    at.tell(stands);
    expect(at.now().notice !== null, code).toBe(stays);
  }
  const written = await refused('talk-send-too-long');
  written.write('Fix');
  expect(written.now().notice).toBeNull();
  const looked = await refused('talk-send-half-typed');
  looked.boxes.looked('task');
  expect(looked.now().notice).toBeNull();
});

it('asks for one stop at a time and says why one was not made', async () => {
  const at = scene({ stands: 'works' });
  const first = at.boxes.stop('task', 'a');
  void at.boxes.stop('task', 'a');
  expect([at.stops.length, at.now().isStopping]).toEqual([1, true]);
  at.stops[0]!({ kind: 'refused', code: 'talk-stop-menu-stands' });
  await first;
  expect(at.now()).toMatchObject({ isStopping: false, notice: { is: 'refused', what: 'stop', code: 'talk-stop-menu-stands' } });
  const second = at.boxes.stop('task', 'a');
  at.stops[1]!({ kind: 'unknown' });
  await second;
  expect(at.now().notice).toEqual({ is: 'stop-not-told' });
});

it('says of a message that may stand in a terminal only while the task has that terminal', async () => {
  const at = scene();
  const leave = at.follow();
  at.write('Fix it');
  const answer = at.send();
  leave();
  at.follow('b');
  at.sends[0]!({ kind: 'not-entered', why: 'person-typed' });
  await answer;
  expect(at.now()).toMatchObject({ draft: '', left: { text: 'Fix it', isGone: true } });
  expect(at.held.get('task')).toBe(false);
});

it('shows no message on its way that the terminal before took', async () => {
  const at = scene();
  const leave = at.follow();
  at.write('Fix it');
  const answer = at.send();
  leave();
  at.follow('b');
  at.sends[0]!({ kind: 'entered' });
  await answer;
  expect(at.now()).toMatchObject({ draft: '', outgoing: null, left: null });
});

it('keeps what is not sent through the end of the app, and brings back what the last run left', async () => {
  const at = scene();
  expect(at.boxes.read('left')).toMatchObject({ draft: 'From before', outgoing: null, notice: null });
  expect(at.boxes.read('left'), 'the same one, or every look at it would draw again').toBe(at.boxes.read('left'));
  at.write('Fix it');
  expect(at.kept.get('task')).toBe('Fix it');
  const answer = at.send();
  expect(at.kept.get('task'), 'on its way').toBe('');
  at.sends[0]!({ kind: 'refused', code: 'talk-send-busy' });
  await answer;
  expect(at.kept.get('task')).toBe('Fix it');
  at.boxes.forget('left');
  expect([at.kept.get('left'), at.boxes.read('left').draft]).toEqual(['', '']);
});

it('says which box has a message left in its terminal, which ends with the app', async () => {
  const at = scene();
  at.write('Fix it');
  expect(at.held.get('task')).toBe(false);
  const answer = at.send();
  at.sends[0]!({ kind: 'not-entered', why: 'asks' });
  await answer;
  expect(at.held.get('task')).toBe(true);
  at.boxes.forget('task');
  expect([at.held.get('task'), at.now().draft, at.now().left]).toEqual([false, '', null]);
});

it('keeps a draft for each of its owners, and draws nothing where nothing changed', () => {
  const at = scene();
  at.follow();
  at.write('Mine');
  at.boxes.write('other', 'Theirs');
  const drawn = vi.fn();
  at.boxes.subscribe(drawn);
  at.tell({ stands: 'works' });
  expect(drawn).not.toHaveBeenCalled();
  expect([at.now().draft, at.boxes.read('other').draft]).toEqual(['Mine', 'Theirs']);
});

it('says no more that the agent is gone once another one runs, in a new terminal or in the same, and keeps the words', async () => {
  const gone = () => sentScene({ kind: 'refused', code: 'talk-send-agent-gone' }, { stands: 'ended' });
  const there = await gone();
  there.tell({ stands: 'ended', lines: [] });
  expect(there.now().notice).toMatchObject({ code: 'talk-send-agent-gone' });
  there.tell({ stands: 'no-turn' });
  expect(there.now()).toMatchObject({ draft: 'Fix it', notice: null });
  const anew = await gone();
  anew.follow('b');
  expect(anew.now()).toMatchObject({ draft: 'Fix it', notice: null });
});

/** `Fix it`, with which an agent was started in terminal `b`. */
async function startedScene(opens: string | null = 'b') {
  const at = scene({ stands: 'ended' });
  const left = at.follow();
  at.write('Fix it');
  await at.boxes.start('task', async () => opens);
  return { ...at, left };
}

it('keeps what an agent was started with in sight until its conversation says it', async () => {
  const at = await startedScene();
  expect(at.now()).toMatchObject({ draft: '', outgoing: { text: 'Fix it', is: 'starts' } });
  at.tell({ lines: [personLine('Fix it', -5_000)] });
  expect(at.now().outgoing, 'the ended conversation tells nothing of it').not.toBeNull();
  at.left();
  at.tell({ stands: 'no-turn' });
  at.follow('b');
  expect(at.now().outgoing).not.toBeNull();
  at.tell({ stands: 'works', lines: [personLine('Fix it', 3_000)] });
  expect(at.now()).toMatchObject({ draft: '', outgoing: null });
  at.tell({ stands: 'ended' });
  expect(at.now().draft).toBe('');
});

it('has the words back where no agent opened, or where it left without them', async () => {
  expect((await startedScene(null)).now()).toMatchObject({ draft: 'Fix it', outgoing: null });
  const at = await startedScene();
  at.left();
  at.tell({ stands: 'no-turn' });
  at.follow('b');
  at.write('And the tests');
  at.tell({ stands: 'ended' });
  expect(at.now()).toMatchObject({ draft: 'Fix it\n\nAnd the tests', outgoing: null, notice: { is: 'returned', why: 'gone' } });
  // Its terminal is gone, and the conversation is read again as it ended.
  const later = await startedScene();
  later.left();
  later.follow('a');
  expect(later.now().draft).toBe('Fix it');
});

it('has the words back from an agent that ended unheard, and only from the one they were given to', async () => {
  const at = await startedScene();
  at.boxes.ended('task', 'a', 'unheard');
  expect(at.now().outgoing).toMatchObject({ text: 'Fix it', is: 'starts' });
  at.boxes.ended('task', 'b', 'unheard');
  expect(at.now()).toMatchObject({ draft: 'Fix it', outgoing: null, notice: { is: 'returned', why: 'gone' } });
  at.boxes.ended('task', 'b', 'unheard');
  expect(at.now().draft).toBe('Fix it');
});

it('puts no words back that an agent read and ended after while nobody looked', async () => {
  const at = await startedScene();
  at.left();
  at.tell({ stands: 'ended', lines: [personLine('Fix it', 3_000)] });
  at.follow('b');
  expect(at.now()).toMatchObject({ draft: '', outgoing: null, notice: null });
});

it('puts no words back that an ended agent may have read, and asks before they go with the app, until its conversation says them', async () => {
  const at = await startedScene();
  expect(at.held.get('task')).toBe(false);
  at.boxes.ended('task', 'b', 'untold');
  expect(at.now()).toMatchObject({ draft: '', outgoing: { text: 'Fix it', is: 'not-told' } });
  expect(at.held.get('task')).toBe(true);
  at.follow('b');
  at.tell({ stands: 'ended', lines: [personLine('Fix it', 3_000)] });
  expect(at.now()).toMatchObject({ draft: '', outgoing: null });
  expect(at.held.get('task')).toBe(false);
});

it('gives the message of another box back here where the agent leaves without it, and keeps the words of this one', async () => {
  const at = scene({ stands: 'ended' });
  const left = at.follow();
  at.write('And the tests');
  const starting = at.boxes.startWith('task', '2 notes', async () => 'b');
  expect([at.now().draft, at.now().outgoing?.is, at.held.get('task')]).toEqual(['And the tests', 'asking', true]);
  expect(await starting).toBe('b');
  expect(at.now().outgoing).toMatchObject({ text: '2 notes', is: 'starts' });
  left();
  at.tell({ stands: 'no-turn' });
  at.follow('b');
  at.tell({ stands: 'ended' });
  expect(at.now()).toMatchObject({ draft: '2 notes\n\nAnd the tests', outgoing: null });
  expect(await at.boxes.startWith('task', 'more', async () => null)).toBeNull();
  expect(at.now(), 'one that nothing opened for stays with whoever wrote it').toMatchObject({ draft: '2 notes\n\nAnd the tests', outgoing: null });
});

it('keeps what an agent was started with where the next message of another box is refused', async () => {
  const at = await startedScene();
  const second = at.boxes.post('task', { terminal: 'b', id: 'next', text: 'and this', limit: 'follows' });
  at.sends[0]!({ kind: 'refused', code: 'talk-send-busy' });
  await second;
  expect(at.now().outgoing).toMatchObject({ text: 'Fix it', is: 'starts' });
  at.left();
  at.tell({ stands: 'no-turn' });
  at.follow('b');
  at.tell({ stands: 'ended' });
  expect(at.now().draft).toBe('Fix it');
});

it('starts with no words where the box has none, and only once', async () => {
  const at = scene({ stands: 'ended' });
  const start = vi.fn(async () => 'b');
  await at.boxes.start('task', start);
  expect([start.mock.calls, at.now().outgoing]).toEqual([[['']], null]);
  at.write('Fix it');
  const presses = [at.boxes.start('task', start), at.boxes.start('task', start)];
  await Promise.all(presses);
  expect(start.mock.calls).toEqual([[''], ['Fix it']]);
});

it('puts a returned message into the box once, however often the page is made anew', async () => {
  const first = await sentScene({ kind: 'not-entered', why: 'person-typed' });
  first.tell({ sending: sentAs(LEFT) });
  first.tell({ stands: 'ended' });
  expect(first.now().draft).toBe('Fix it');

  const again = scene({ sending: sentAs(LEFT), stands: 'ended' });
  again.kept.set('task', first.kept.get('task')!);
  again.follow();
  expect(again.now()).toMatchObject({ draft: 'Fix it', notice: { is: 'returned' } });
});

it('has quitting ask while a message is on its way, and no longer once it is there', async () => {
  const at = scene();
  at.follow();
  at.write('Fix it');
  const sending = at.send();
  expect([at.now().draft, at.held.get('task')]).toEqual(['', true]);
  at.sends[0]!({ kind: 'entered' });
  await sending;
  expect(at.held.get('task')).toBe(false);

  let opened = (_: string | null) => {};
  at.write('And the tests?');
  const starting = at.boxes.start('task', () => new Promise((end) => { opened = end; }));
  expect(at.held.get('task')).toBe(true);
  opened('b');
  await starting;
  expect(at.held.get('task')).toBe(false);
});
