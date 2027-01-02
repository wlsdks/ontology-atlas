import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import type { TalkView } from '@/shared/contract/task-asks';

import type { TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';
import { createStrayKey } from '@/shared/lib/keyboard/stray-key';

import failures from '../../../../messages/en/failures.json';
import talkBox from '../../../../messages/en/talkBox.json';
import type { BoxNotice, TalkBoxState } from '../model/talk-boxes';
import { MessagesUnderWay } from './MessagesUnderWay';
import { TalkBox, type BoxRests } from './TalkBox';
import type { TalkBoxHandle } from './use-talk-box';

const EMPTY: TalkBoxState = { draft: '', outgoing: null, left: null, returned: null, notice: null, isStopping: false };
type View = Pick<TalkView, 'stands' | 'stopping' | 'sending'>;

const RESTS: BoxRests = { says: 'Nothing runs now.', word: 'Continue', isStarting: false };

function Shown({ box, view, isAsked, rests = null, program = 'claude-code' }: { box: TalkBoxHandle; view: View; isAsked: boolean; rests?: BoxRests | null; program?: TalkProgramId }) {
  const [inputRef, panelRef] = [useRef<HTMLTextAreaElement>(null), useRef<HTMLDivElement>(null)];
  const [strayKey] = useState(createStrayKey);
  return <div ref={panelRef}><MessagesUnderWay program={program} box={box} view={view} /><TalkBox program={program} box={box} view={view} isAsked={isAsked} inputRef={inputRef} panelRef={panelRef} rests={rests} strayKey={strayKey} /></div>;
}

function show(state: Partial<TalkBoxState> = {}, view: Partial<View> = {}, isAsked = false, rests: BoxRests | null = null, program?: TalkProgramId) {
  const box = { state: { ...EMPTY, ...state }, write: vi.fn(), send: vi.fn(), stop: vi.fn(), openTerminal: vi.fn() };
  render(<IntlProvider locale="en" timeZone="UTC" messages={{ failures, talkBox }}><Shown box={box} view={{ stands: 'answered', stopping: null, sending: null, ...view }} isAsked={isAsked} rests={rests} program={program} /></IntlProvider>);
  return box;
}
const text = () => screen.getByTestId('talk-box-text');
const press = (key: string, more: object = {}) => fireEvent.keyDown(text(), { key, ...more });

afterEach(cleanup);

it('sends by Enter, and neither by Shift with it, nor held down, nor while a letter is composed', () => {
  const box = show({ draft: '고쳐' });
  press('Enter', { shiftKey: true });
  press('Enter', { repeat: true });
  press('Enter', { isComposing: true });
  press('Enter', { keyCode: 229 });
  expect(box.send).not.toHaveBeenCalled();
  press('Enter');
  expect(box.send).toHaveBeenCalledTimes(1);
});

it('keeps Send in its place, off while nothing is written, and adds Stop only while a turn runs', () => {
  show({}, { stands: 'works' });
  expect(screen.getByTestId('talk-box-stop')).toBeEnabled();
  expect(screen.getByTestId('talk-box-send')).toBeDisabled();
  cleanup();
  show({ draft: 'Next' }, { stands: 'works' });
  expect(screen.getByTestId('talk-box-stop')).toBeEnabled();
  expect(screen.getByTestId('talk-box-send')).toBeEnabled();
  cleanup();
  show({ draft: 'Next' });
  expect(screen.queryByTestId('talk-box-stop')).toBeNull();
});

it('stops by Escape only while a turn runs, once, and not while a letter is composed', () => {
  const works = show({}, { stands: 'works' });
  press('Escape', { isComposing: true });
  press('Escape', { repeat: true });
  expect(works.stop).not.toHaveBeenCalled();
  press('Escape');
  expect(works.stop).toHaveBeenCalledTimes(1);
  cleanup();
  const rests = show();
  press('Escape');
  expect(rests.stop).not.toHaveBeenCalled();
  cleanup();
  const stopping = show({}, { stands: 'works', stopping: 'asked' });
  press('Escape');
  expect(stopping.stop).not.toHaveBeenCalled();
  expect(screen.getByTestId('talk-box-stop')).toBeDisabled();
});

it('neither sends nor stops while a question waits', () => {
  for (const [stands, isAsked] of [['works', true], ['asks', false], ['asks-elsewhere', false]] as const) {
    const box = show({ draft: 'Next' }, { stands }, isAsked);
    press('Enter');
    press('Escape');
    fireEvent.click(screen.getByTestId('talk-box-send'));
    if (stands === 'works') fireEvent.click(screen.getByTestId('talk-box-stop'));
    expect([box.send.mock.calls.length, box.stop.mock.calls.length], stands).toEqual([0, 0]);
    cleanup();
  }
});

it('says on Enter that a question comes first, not before, and only until it is answered', () => {
  const box = { state: { ...EMPTY, draft: 'Next' }, write: vi.fn(), send: vi.fn(), stop: vi.fn(), openTerminal: vi.fn() };
  const drawn = (isAsked: boolean) => <IntlProvider locale="en" timeZone="UTC" messages={{ failures, talkBox }}><Shown box={box} view={{ stands: 'works', stopping: null, sending: null }} isAsked={isAsked} /></IntlProvider>;
  const { rerender } = render(drawn(true));
  expect(screen.queryByTestId('talk-box-notice')).toBeNull();
  press('Enter');
  expect(screen.getByTestId('talk-box-notice')).toHaveTextContent(failures['talk-send-agent-asks']);
  rerender(drawn(false));
  expect(screen.queryByTestId('talk-box-notice')).toBeNull();
  rerender(drawn(true));
  expect(screen.queryByTestId('talk-box-notice'), 'the next question is another one').toBeNull();
});

const refused = (code: string): BoxNotice => ({ is: 'refused', what: code.startsWith('talk-stop') ? 'stop' : 'send', code });

it('says every refusal in its own sentence, with the way to the terminal where only that helps', () => {
  const offers = Object.keys(failures).filter((code) => /^talk-(send|stop)-/.test(code)).flatMap((code) => {
    show({ notice: refused(code) });
    expect(screen.getByTestId('talk-box-notice')).toHaveTextContent(failures[code as keyof typeof failures]);
    const isOffered = screen.queryByTestId('talk-box-open-terminal') !== null;
    cleanup();
    return isOffered ? [code] : [];
  });
  expect(offers.toSorted()).toEqual(['talk-send-agent-gone', 'talk-send-half-typed', 'talk-send-line-not-found', 'talk-send-menu-stands', 'talk-send-no-talk', 'talk-send-not-heard', 'talk-stop-agent-gone', 'talk-stop-line-not-found', 'talk-stop-menu-stands', 'talk-stop-no-talk']);
});

it('lets go of the refusal by an agent that ended once the box says so itself, and keeps the words', () => {
  const refused = (code: string): Partial<TalkBoxState> => ({ draft: 'And the tests', notice: { is: 'refused', what: 'send', code } });
  show(refused('talk-send-agent-gone'), { stands: 'ended' }, false, RESTS);
  expect(screen.queryByTestId('talk-box-notice')).toBeNull();
  expect(screen.getByTestId('talk-box-rests')).toHaveTextContent(RESTS.says);
  expect(text()).toHaveValue('And the tests');
  cleanup();
  show(refused('talk-send-half-typed'), { stands: 'ended' }, false, RESTS);
  expect(screen.getByTestId('talk-box-notice')).toBeInTheDocument();
});

it('keeps what was written where the work cannot go on from here, with nothing to press', () => {
  const box = show({ draft: 'And the tests' }, { stands: 'ended' }, false, { ...RESTS, word: null });
  expect(screen.getByTestId('talk-box-rests')).toHaveTextContent(RESTS.says);
  expect(screen.queryByTestId('work-continue') ?? screen.queryByTestId('talk-box-send')).toBeNull();
  fireEvent.keyDown(text(), { key: 'Enter' });
  expect(box.send).not.toHaveBeenCalled();
  expect(text()).toHaveValue('And the tests');
});

it('names the agent that the words go to, in the box and where they did not arrive', () => {
  show({ draft: 'And the tests', notice: { is: 'refused', what: 'send', code: 'talk-send-agent-gone' } }, {}, false, null, 'codex');
  expect(screen.getByRole('textbox', { name: 'Message Codex' })).toBe(text());
  expect(screen.getByTestId('talk-box-notice')).toHaveTextContent('Codex');
  cleanup();
  show({ notice: { is: 'returned', why: 'gone' } }, {}, false, null, 'codex');
  expect(screen.getByTestId('talk-box-notice')).toHaveTextContent('Codex');
  expect(document.body).not.toHaveTextContent('Claude');
});

it('says that a stop was not confirmed, whether Atlas or the page lost its answer', () => {
  show({}, { stands: 'works', stopping: 'not-told' });
  expect(screen.getByTestId('talk-box-notice')).toHaveTextContent(talkBox.stopNotConfirmed);
  cleanup();
  const box = show({ notice: { is: 'stop-not-told' } }, { stands: 'works' });
  fireEvent.click(screen.getByTestId('talk-box-open-terminal'));
  expect(box.openTerminal).toHaveBeenCalledTimes(1);
});

const said = () => screen.getAllByTestId('talk-under-way').map((each) => each.textContent);

it('shows a message until it is said back, with what became of it', () => {
  show({ outgoing: { id: '1', text: 'Fix \u202eit', is: 'asking', sentAtMs: 0 } });
  expect(said()).toEqual([String.raw`Fix \u{202e}it`]);
  cleanup();
  show({}, { stands: 'works', sending: { id: '1', text: 'Fix it', state: { kind: 'entered' } } });
  expect(said()).toEqual([`Fix it${talkBox.next}`]);
  cleanup();
  show({}, { sending: { id: '1', text: 'Fix it', state: { kind: 'not-told' } } });
  expect(said()).toEqual([`Fix it${talkBox.notConfirmed}${talkBox.openTerminal}`]);
  cleanup();
  show({}, { sending: { id: '1', text: '', state: { kind: 'sent' } } });
  expect(screen.queryByTestId('talk-under-way')).toBeNull();
});

it('says why a message was not entered, and shows it once', () => {
  for (const why of ['person-typed', 'asks', 'menu-stands', 'line-not-found', 'not-there', 'gone', 'nothing-holds'] as const) {
    show({ left: { id: '1', text: 'Fix it', why, sentAtMs: 0, isSeen: true, isGone: false } }, { sending: { id: '1', text: 'Fix it', state: { kind: 'not-entered', why } } });
    // Where the agent ended, the person's own shell may stand there and run what is entered. One held back for its limit was never typed.
    expect(said()).toEqual([`Fix it${talkBox.why[why].replace('{program}', 'Claude Code')}${why === 'gone' || why === 'nothing-holds' ? '' : ` ${talkBox.mayStand}`}${talkBox.openTerminal}`]);
    cleanup();
  }
  show({ left: { id: '1', text: 'Fix it', why: 'asks', sentAtMs: 0, isSeen: true, isGone: true } });
  expect(said()).toEqual([`Fix it${talkBox.notConfirmed}${talkBox.openTerminal}`]);
  cleanup();
  show({ returned: '1', draft: 'Fix it' }, { stands: 'ended', sending: { id: '1', text: 'Fix it', state: { kind: 'not-entered', why: 'gone' } } });
  expect(screen.queryByTestId('talk-under-way'), 'its text is back in the box').toBeNull();
});
