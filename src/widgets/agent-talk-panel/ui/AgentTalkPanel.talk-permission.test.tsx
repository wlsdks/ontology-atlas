/** What the permission card stops over the talk, how it is answered, and how Running answers it from another screen. */
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { inTalk, openPanel, panel, resetPanel, say, waitFor, working } from '@/tests/helpers/panel-over-talk';
import { TURN_SILENCE_LIMIT_MS } from '@/features/agent-talk/model/turn-liveness';
import type { Wanted } from '@/shared/contract/task-asks';
import { chatWaits } from '@/shared/lib/agent-chat/chat-waits';
import { did } from '@/shared/lib/agent-chat/talk/talk.fixture';

const OUTSIDE = '/somewhere/else.md';
const write = (file: string): Wanted => ({ kind: 'write', file, text: 'x', others: [] });
const read = (file: string): Wanted => ({ kind: 'tool', name: 'Read', fields: [{ name: 'file_path', value: file }] });
const push: Wanted = { kind: 'command', command: 'git push origin', description: null, inBackground: false, limitMs: null, others: [] };

const card = () => screen.findByTestId('talk-permission-card');
const waitOf = (ask: string) => [...chatWaits.read()].find(([key]) => key.endsWith(`:${ask}`));
const respond = (ask: string, choice: 'allow_once' | 'reject_once') => chatWaits.respond(waitOf(ask)?.[0] ?? ask, choice);
const isPublished = (ask: string, answer: object) => waitFor(() => expect(waitOf(ask)?.[1].answer).toEqual(answer));

afterEach(resetPanel);

describe('the permission card stops the agent', () => {
  it('shows the path whole, offers no way out but an answer, and goes with it', async () => {
    const { talk } = await working();
    await inTalk(() => talk.ask('a', write(OUTSIDE)));
    const shown = await card();
    expect(screen.getByTestId('talk-permission-path')).toHaveTextContent(OUTSIDE);
    expect([...shown.querySelectorAll('button')].map((button) => button.dataset.testid)).toEqual(['talk-permission-reject', 'talk-permission-allow']);
    expect(talk.did.answers).toEqual([]);

    fireEvent.click(screen.getByTestId('talk-permission-reject'));
    await waitFor(() => expect(talk.answersTo('a')).toEqual(['refuse']));
    // It leaves with a motion, and is pressed no more meanwhile.
    const leaving = screen.queryByTestId('talk-permission-card');
    if (leaving) expect(leaving.closest('[inert]')).not.toBeNull();
    await waitFor(() => expect(screen.queryByTestId('talk-permission-card')).toBeNull());
  });

  it('gives an offer that lasts less weight than allowing once', async () => {
    const { talk } = await working();
    await inTalk(() => talk.ask('a', push, { offers: [{ kind: 'rules', rules: ['Bash(git push *)'], lasts: 'for-the-person-here' }] }));
    const [offer, allow] = [await screen.findByTestId('talk-permission-offer'), screen.getByTestId('talk-permission-allow')];
    expect(offer.className).not.toEqual(allow.className);
    expect(offer.parentElement).not.toBe(allow.parentElement);
  });

  it('shows what a write of the map proposes', async () => {
    const { talk } = await working('Add a concept.');
    const fields = Object.entries({ slug: 'capabilities/contextual-editing', kind: 'capability', title: 'Contextual Meaning Editing', domain: 'domains/graph-modeling' }).map(([name, value]) => ({ name, value }));
    await inTalk(() => talk.ask('a', { kind: 'tool', name: 'mcp__atlas-vault__add_concept', fields }, { isAtlas: true }));
    fireEvent.click(await screen.findByTestId('task-review-depth-details'));
    expect(await screen.findByTestId('talk-ontology-change-review')).toHaveTextContent('Contextual Meaning Editing');
    expect(talk.did.answers).toEqual([]);
    expect(screen.queryByTestId('talk-permission-allow-always')).toBeNull();
  });

  it('asks for one act of the hand with its app and part, for this once alone', async () => {
    const { talk } = await working('Put milk on the list.');
    const fields = [{ name: 'app', value: 'Lists' }, { name: 'part', value: 'Add' }];
    await inTalk(() => talk.ask('a', { kind: 'tool', name: 'mcp__atlas-hand__press', fields }));
    const shown = await card();
    expect(shown).toHaveTextContent('Lists');
    expect(shown).toHaveTextContent('Add');
    expect([...shown.querySelectorAll('button')].map((button) => button.dataset.testid)).toEqual(['talk-permission-reject', 'talk-permission-allow']);
    fireEvent.click(screen.getByTestId('talk-permission-allow'));
    await waitFor(() => expect(talk.answersTo('a')).toEqual(['allow-once']));
  });

  it('does not say that the agent went quiet while it waits for the person', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { talk } = await working();
      await inTalk(() => talk.ask('a', write(OUTSIDE)));
      await card();
      await act(async () => vi.advanceTimersByTimeAsync(TURN_SILENCE_LIMIT_MS + 6_000));
      expect(screen.queryByTestId('talk-turn-silent')).toBeNull();
      expect(panel()).toHaveAttribute('data-talk-status', 'thinking');
    } finally {
      vi.useRealTimers();
    }
  });
});

it('gives a page the agent writes a row of its own, whose path opens the page once it is written', async () => {
  const openPage = vi.fn();
  const { talk } = await working('Write the handover.', { noticeActions: { openPage } });
  await inTalk(() => talk.add('w', did({ tool: 'Write', does: 'change', files: ['/vault/wiki/handover.md'] }, 'runs')));
  await waitFor(() => expect(document.querySelector('[data-file-step="write-page"]')).toHaveTextContent('wiki/handover.md'));
  expect(screen.queryByTestId('talk-open-page')).toBeNull();
  await inTalk(() => talk.tell({ kind: 'step-became', id: 'w', state: 'done', startedAt: null, endedAt: null, returned: 'nothing' }));
  fireEvent.click(await screen.findByTestId('talk-open-page'));
  expect(openPage).toHaveBeenCalledWith('wiki/handover.md');
});

describe('Running answers an open request by the answer of its card', () => {
  it('allows a read outside the folder once, and its card goes', async () => {
    const { talk } = await working();
    await inTalk(() => talk.ask('a', read(OUTSIDE)));
    await isPublished('a', { kind: 'outsideAccess', path: OUTSIDE });
    act(() => expect(respond('a', 'allow_once')).toBe('sent'));
    await waitFor(() => expect(talk.answersTo('a')).toEqual(['allow-once']));
    await waitFor(() => expect(waitOf('a')).toBeUndefined());
    expect(respond('a', 'allow_once')).toBe('answeredThere');
    await waitFor(() => expect(screen.queryByTestId('talk-permission-card')).toBeNull());
  });

  it.each(['card', 'running'] as const)('refuses a command it shows whole, and its row says so alike by the %s', async (where) => {
    const { talk } = await working('Push the branch.');
    await inTalk(() => {
      talk.add('p', did({ command: 'git push origin' }, 'runs'));
      talk.ask('a', push, { step: 'p', elsewhere: '/code' });
    });
    await isPublished('a', { kind: 'command', command: 'git push origin', cwd: '/code' });
    if (where === 'card') fireEvent.click(await screen.findByTestId('talk-permission-reject'));
    else act(() => expect(respond('a', 'reject_once')).toBe('sent'));
    await waitFor(() => expect(talk.answersTo('a')).toEqual(['refuse']));
    await inTalk(() => talk.tell({ kind: 'step-became', id: 'p', state: 'refused', startedAt: null, endedAt: null, returned: 'nothing' }));
    await waitFor(() => expect(document.querySelector('[data-tool-outcome="declined"]')).not.toBeNull());
  });

  it('says that the card answered first to a press in the same moment', async () => {
    const { talk } = await working();
    await inTalk(() => talk.ask('a', read(OUTSIDE)));
    await isPublished('a', { kind: 'outsideAccess', path: OUTSIDE });
    let fromRunning: string | undefined;
    act(() => {
      fireEvent.click(screen.getByTestId('talk-permission-allow'));
      fromRunning = respond('a', 'reject_once');
    });
    expect(fromRunning).toBe('answeredThere');
    await waitFor(() => expect(talk.answersTo('a')).toEqual(['allow-once']));
  });

  it('leaves a turn that would end away from its screen to its own card', async () => {
    const { talk } = await working('Refresh this page.', { parksTurns: 'chosen' });
    await inTalk(() => talk.ask('a', read(OUTSIDE)));
    await waitFor(() => expect(screen.getByTestId('talk-permission-allow')).toBeEnabled());
    await isPublished('a', { kind: 'openThere' });
    expect(respond('a', 'allow_once')).toBe('answeredThere');
    expect(talk.did.answers).toEqual([]);
    fireEvent.click(screen.getByTestId('talk-permission-allow'));
    await waitFor(() => expect(talk.answersTo('a')).toEqual(['allow-once']));
  });

  it.each([
    ['chosen to outlive its screen', { parksTurns: 'chosen', turnOutlivesScreen: () => true }],
    ['that only reads', { parksTurns: 'chosen', turnReadOnly: () => true }],
  ] as const)('answers a turn %s in place', async (_, props) => {
    const { talk } = await working('Look at the shop.', props);
    await inTalk(() => talk.ask('a', read(OUTSIDE)));
    await isPublished('a', { kind: 'outsideAccess', path: OUTSIDE });
    act(() => expect(respond('a', 'allow_once')).toBe('sent'));
    await waitFor(() => expect(talk.answersTo('a')).toEqual(['allow-once']));
  });

  it('has nothing to send for a write, which is read in its conversation', async () => {
    const { talk } = await working();
    await inTalk(() => talk.ask('a', write(OUTSIDE)));
    await isPublished('a', { kind: 'openThere' });
    expect(respond('a', 'allow_once')).toBe('answeredThere');
    expect(talk.did.answers).toEqual([]);
    expect(await card()).toBeInTheDocument();
  });
});

it('opens a terminal again for a request a door sends after the last one ended', async () => {
  const { claude, talk, shows } = await openPanel();
  await say(claude, 'Tidy the notes.');
  await inTalk(() => { claude.finish(); claude.dies(); });
  shows({ openingRequest: { text: 'Check the wiki again.', nonce: 3 } });
  await waitFor(() => expect(claude.asked).toEqual(['Tidy the notes.', 'Check the wiki again.']));
  expect(talk.did.opened).toHaveLength(2);
});
