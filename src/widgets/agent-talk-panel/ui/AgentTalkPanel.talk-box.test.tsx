/** The box and the requests a screen hands to a panel over the talk: what is held, what goes out, and what stands in the thread meanwhile. */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { box, inTalk, newClaude, openPanel, PANEL, press, resetPanel, say, stands, userRows, waitFor, working, write, type PanelProps } from '@/tests/helpers/panel-over-talk';
import type { ListedTalk } from '@/shared/contract/task-asks';
import { createChatDraftStore } from '@/shared/lib/agent-chat/chat-drafts';
import { EMPTY_BOX } from '@/shared/lib/agent-chat/message-box';
import { did, lineOf, saidOf, turnOf } from '@/shared/lib/agent-chat/talk/talk.fixture';
import { endingLosesWords } from '@/shared/lib/navigation/unsaved-text';

import { keptPanels } from '../model/kept-panels';
import { AgentTalkPanel } from './AgentTalkPanel';

afterEach(resetPanel);

/** A panel that still reads which conversations the folder has. */
function starting(props: Partial<PanelProps> = {}) {
  const claude = newClaude();
  let isRead = () => {};
  const lists = claude.wire.list;
  claude.wire.list = (of) => new Promise((resolve) => { isRead = () => resolve(lists(of)); });
  const view = render(<AgentTalkPanel {...PANEL} {...props} />);
  return {
    claude, view,
    shows: (next: Partial<PanelProps>) => view.rerender(<AgentTalkPanel {...PANEL} {...props} {...next} />),
    isReady: () => act(async () => { claude.wire.list = lists; isRead(); }),
  };
}
const held = () => screen.getByTestId('talk-starting-held');
const enter = () => {
  fireEvent.keyDown(box(), { key: 'Enter' });
  fireEvent.keyUp(box(), { key: 'Enter' });
};

describe('while the panel starts', () => {
  it('shows that it waits, and the first requests without a press', async () => {
    starting({ suggestions: [{ kind: 'check', params: { count: 80 } }], composerSubject: 'Checkout' });
    expect(await screen.findByTestId('talk-starting')).toHaveTextContent('starting.title');
    expect(screen.getByTestId('talk-starting-suggestion-check').tagName).toBe('LI');
    expect(within(screen.getByTestId('talk-starting-suggestions')).queryAllByRole('button')).toEqual([]);
    expect(screen.queryByTestId('talk-suggestion-check')).toBeNull();
    expect(box().placeholder).toContain('Checkout');
  });

  it.each([['is there', true], ['is none', false]])('says that it connects only where no talk of before is on its way: one %s', async (_which, isThere) => {
    const claude = newClaude();
    if (isThere) claude.talk.keep('c-1', { stands: 'ended', turns: [turnOf('turn-1', { ended: { kind: 'whole' } })], lines: [lineOf('w1', saidOf('A day.'), 'turn-1')] });
    else claude.talk.keep('c-other', { stands: 'works' }, { program: 'codex', terminal: 'terminal-of-codex' });
    let goesOn = () => {};
    const waits = new Promise<void>((resolve) => { goesOn = resolve; });
    claude.talk.next.show = waits;
    const ends = claude.wire.end;
    claude.wire.end = async (terminal) => { await waits; return ends(terminal); };
    const isSaid = () => screen.queryByTestId('talk-starting') !== null;
    const view = render(<AgentTalkPanel {...PANEL} resumeLatest sessionEnabled={false} />);
    await act(async () => {});
    expect(isSaid(), 'before the panel stands').toBe(false);
    view.rerender(<AgentTalkPanel {...PANEL} resumeLatest />);
    if (isThere) await waitFor(() => expect(claude.talk.did.shown).toEqual(['c-1']));
    else await waitFor(() => expect(isSaid()).toBe(true));
    expect(isSaid()).toBe(!isThere);
    await act(async () => goesOn());
    await stands('ready');
    expect(isSaid()).toBe(false);
  });

  it('holds the last request pressed, in sight, and sends it once', async () => {
    const { claude, isReady } = starting();
    write('Summarise the budget page');
    enter();
    expect(held()).toHaveTextContent('Summarise the budget page');
    expect(box().value).toBe('');
    press('List the payment concepts');
    expect(held()).toHaveTextContent('List the payment concepts');
    await isReady();
    await waitFor(() => expect(claude.asked).toEqual(['List the payment concepts']));
    await inTalk(() => claude.finish());
    await stands('ready');
    expect(claude.asked).toHaveLength(1);
  });

  it('holds one pressed while the dock still opens', async () => {
    const claude = newClaude();
    const { rerender } = render(<AgentTalkPanel {...PANEL} sessionEnabled={false} />);
    press('Summarise the budget page');
    expect(held()).toHaveTextContent('Summarise the budget page');
    rerender(<AgentTalkPanel {...PANEL} sessionEnabled />);
    await waitFor(() => expect(claude.asked).toEqual(['Summarise the budget page']));
  });

  it('keeps the held request while words that came back stand as they were', () => {
    const draftStore = createChatDraftStore(null);
    draftStore.write({ box: { ...EMPTY_BOX, draft: 'Which parts of checkout' }, prefillNonce: null });
    starting({ draftStore, prefillRequest: { text: 'Check the cart.', nonce: 1 } });
    enter();
    enter();
    expect(held()).toHaveTextContent('Check the cart.');
    expect(box().value).toBe('Which parts of checkout');
    expect(screen.getByTestId('talk-send')).toBeDisabled();
    write('Which parts of checkout are tested?');
    enter();
    expect(held()).toHaveTextContent('Which parts of checkout are tested?');
  });

  it('keeps the words that came back out of a terminal whose agent has not begun', async () => {
    const draftStore = createChatDraftStore(null);
    draftStore.write({ box: { ...EMPTY_BOX, draft: 'Which parts of checkout' }, prefillNonce: null });
    const { claude } = await openPanel({ draftStore, prefillRequest: { text: 'Check the cart.', nonce: 1 } }, newClaude({ asksToTrust: true }));
    const hears = vi.spyOn(claude.wire, 'read');
    enter();
    await waitFor(() => expect(hears).toHaveBeenCalled());
    await inTalk(() => {});
    enter();
    expect(box().value).toBe('Which parts of checkout');
    expect(screen.getByTestId('talk-send')).toBeDisabled();
    await inTalk(() => claude.trusted());
    expect(claude.asked).toEqual(['Check the cart.']);
    enter();
    await waitFor(() => expect(claude.asked).toEqual(['Check the cart.', 'Which parts of checkout']));
  });

  it('puts a request that is taken back before what was written since', () => {
    starting();
    press('Summarise the budget page');
    write('And the plan');
    fireEvent.click(screen.getByTestId('talk-starting-take-back'));
    expect(box().value).toBe('Summarise the budget page\n\nAnd the plan');
  });

  it('puts the held request back when the person picks another tool, stops the start, or takes it back', async () => {
    for (const how of ['tool', 'stop', 'take-back'] as const) {
      const { claude, shows, isReady } = starting();
      press('Summarise the budget page');
      if (how === 'tool') shows({ runtimeId: 'codex-acp' });
      else fireEvent.click(screen.getByTestId(how === 'stop' ? 'talk-stop-connecting' : 'talk-starting-take-back'));
      await waitFor(() => expect(box().value, how).toBe('Summarise the budget page'));
      expect(screen.queryByTestId('talk-starting-held')).toBeNull();
      await isReady();
      expect(claude.asked, how).toEqual([]);
      await resetPanel();
    }
  });

  it('moves nothing beside the picker as the connecting ends', async () => {
    const { isReady } = starting();
    const afterPicker = () => {
      const picker = screen.getByTestId('talk-runtime');
      return screen.getAllByRole('button')
        .filter((button) => picker.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING)
        .map((button) => button.dataset.testid);
    };
    expect(screen.getByTestId('talk-stop-connecting')).toBeInTheDocument();
    const before = afterPicker();
    await isReady();
    await waitFor(() => expect(screen.queryByTestId('talk-stop-connecting')).toBeNull());
    expect(before).toEqual(afterPicker());
  });

  it('sends the request of a screen first, and puts a held one back in the box', async () => {
    const { claude, isReady } = starting({ openingRequest: { text: 'Build a first ontology for /repo.\nScope: everything', nonce: 11 } });
    expect(screen.getByTestId('talk-starting-opening')).toHaveTextContent('Build a first ontology for /repo.');
    expect(screen.getByTestId('talk-starting-opening')).not.toHaveTextContent('Scope:');
    press('Then check the map');
    await isReady();
    await waitFor(() => expect(claude.asked).toEqual(['Build a first ontology for /repo.\nScope: everything']));
    expect(box().value).toBe('Then check the map');
    await inTalk(() => claude.finish());
    await stands('ready');
    expect(claude.asked).toHaveLength(1);
  });

  it('starts once, however often its screen is drawn again with a new list of servers', async () => {
    const claude = newClaude();
    const lists = vi.spyOn(claude.wire, 'list');
    const of = () => <AgentTalkPanel {...PANEL} mcpServers={[{ name: 'atlas-vault' }]} />;
    const { rerender } = render(of());
    for (let again = 0; again < 3; again += 1) rerender(of());
    await stands('ready');
    expect(lists).toHaveBeenCalledTimes(1);
  });

  it('waits for a kept turn that writes in its folder, and offers its Stop', async () => {
    const claude = newClaude();
    const lists = vi.spyOn(claude.wire, 'list');
    const stop = vi.fn();
    keptPanels.seat('library:/vault:claude-acp', { ...PANEL, parksTurns: 'chosen' });
    const report = keptPanels.busyReporter('library:/vault:claude-acp');
    act(() => report(true, false, true, stop));
    render(<AgentTalkPanel {...PANEL} />);
    fireEvent.click(screen.getByTestId('talk-folder-busy-stop'));
    expect(stop).toHaveBeenCalledTimes(1);
    expect(lists).not.toHaveBeenCalled();
    act(() => report(false));
    await stands('ready');
  });
});

describe('a request a screen hands over', () => {
  it('shows one the app wrote as its line, and gives the agent the whole of it', async () => {
    const { claude } = await openPanel({ openingRequest: { text: 'Build a first map of /repo.\n\nRead the code and docs first.', shown: 'Map the code in repo', nonce: 12 } });
    await waitFor(() => expect(claude.asked).toHaveLength(1));
    expect(claude.asked[0]).toContain('Read the code and docs first.');
    expect((await screen.findByText('Map the code in repo', { selector: '[data-talk-entry="user"] p' })).closest('[data-talk-entry]')).toHaveAttribute('data-user-request', 'app-written');
    expect(userRows().join()).not.toContain('Read the code and docs first');
  });

  it('waits while the panel shows another scope, and is told of as sent once it is', async () => {
    const sent = vi.fn();
    const { claude, shows } = await openPanel();
    const openingRequest = { text: 'Review the captured scope.', nonce: 41, scopeKey: 'A' };
    shows({ openingRequest, requestScopeKey: 'B', onOpeningRequestSent: sent });
    await screen.findByText('openingScopeChanged');
    expect([claude.asked, sent.mock.calls]).toEqual([[], []]);
    shows({ openingRequest, requestScopeKey: 'A', onOpeningRequestSent: sent });
    await waitFor(() => expect(sent).toHaveBeenCalledExactlyOnceWith(41));
    await waitFor(() => expect(claude.asked).toHaveLength(1));
  });
});

describe('an investigation', () => {
  const investigation = (nonce: number, revalidate: () => Promise<boolean>) => ({ text: 'Investigate the selected evidence.', shown: 'Check the coupon', nonce, scopeKey: 'A', investigation: { runtimeId: 'claude-acp', revalidate } });

  it('goes out once after its evidence was read again, and asks before a write', async () => {
    const [sent, rejected, revalidate] = [vi.fn(), vi.fn(), vi.fn(async () => true)];
    const { claude, talk, shows } = await openPanel();
    const props = { openingRequest: investigation(601, revalidate), requestScopeKey: 'A', onOpeningRequestSent: sent, onOpeningRequestRejected: rejected };
    shows(props);
    shows(props);
    await waitFor(() => expect(claude.asked).toEqual(['Ontology Atlas: `Check the coupon`\n\nInvestigate the selected evidence.']));
    expect(revalidate).toHaveBeenCalledOnce();
    expect(talk.did.opened[0]?.limitOfTalk).toBe('asks-each-write');
    await inTalk(() => claude.finish());
    await waitFor(() => expect(sent).toHaveBeenCalledExactlyOnceWith(601));
    shows(props);
    await stands('ready');
    expect([claude.asked.length, rejected.mock.calls]).toEqual([1, []]);
  });

  it.each(['its scope is not the one on screen', 'the agent works', 'its evidence changed'])('is refused, never sent later, where %s', async (why) => {
    const rejected = vi.fn();
    const { claude, shows } = await openPanel();
    if (why === 'the agent works') await say(claude, 'Current work.');
    const before = claude.asked.length;
    const openingRequest = investigation(602, async () => why !== 'its evidence changed');
    shows({ openingRequest, requestScopeKey: why === 'its scope is not the one on screen' ? 'B' : 'A', onOpeningRequestRejected: rejected });
    await waitFor(() => expect(rejected).toHaveBeenCalledExactlyOnceWith(602));
    await inTalk(() => claude.finish());
    shows({ openingRequest, requestScopeKey: 'A', onOpeningRequestRejected: rejected });
    await stands('ready');
    expect(claude.asked).toHaveLength(before);
  });

  it('is withdrawn where its dock closes while its evidence is read', async () => {
    const rejected = vi.fn();
    let isCurrent = () => {};
    const { claude, shows } = await openPanel();
    const revalidate = vi.fn(() => new Promise<boolean>((resolve) => { isCurrent = () => resolve(true); }));
    shows({ openingRequest: investigation(605, revalidate), requestScopeKey: 'A', onOpeningRequestRejected: rejected });
    await waitFor(() => expect(revalidate).toHaveBeenCalledOnce());
    shows({ openingRequest: investigation(605, revalidate), requestScopeKey: 'A', sessionEnabled: false, onOpeningRequestRejected: rejected });
    await act(async () => isCurrent());
    await waitFor(() => expect(rejected).toHaveBeenCalledExactlyOnceWith(605));
    expect(claude.asked).toEqual([]);
  });
});

describe('a request seated in the box', () => {
  const LEAD = 'Explain this map from the current ontology evidence only.';
  const DETAIL = 'Scope: the whole folder, read tools only.\n\nquery_ontology({operation:"maintenance_plan"})';
  const SEATED = `${LEAD}\n${DETAIL}`;
  const prefillRequest = { text: SEATED, nonce: 1 };
  const half = () => {
    const draftStore = createChatDraftStore(null);
    draftStore.write({ box: { ...EMPTY_BOX, draft: 'Which parts of checkout' }, prefillNonce: null });
    return draftStore;
  };

  it('stands folded, also in the panel that opens next, and goes out whole', async () => {
    const draftStore = createChatDraftStore(null);
    await openPanel({ prefillRequest, draftStore });
    cleanup();
    const { claude } = await openPanel({ draftStore });
    expect(box().value).toBe(LEAD);
    fireEvent.click(screen.getByTestId('talk-seated-detail'));
    expect(screen.getByTestId('talk-seated-detail-text').textContent).toBe(DETAIL);
    expect(claude.asked).toEqual([]);
    press();
    await waitFor(() => expect(claude.asked).toEqual([SEATED]));
  });

  it.each(['edited', 'cleared', 'sent'] as const)('is not seated again under another tool once it was %s, and a new one is', async (how) => {
    const draftStore = createChatDraftStore(null);
    const { claude } = await openPanel({ prefillRequest, draftStore });
    const left = how === 'edited' ? 'My revised question.' : '';
    if (how === 'sent') {
      press();
      await waitFor(() => expect(claude.asked).toHaveLength(1));
    } else write(left);
    await waitFor(() => expect(draftStore.read().box.draft).toBe(left));
    cleanup();
    const of = (request: { text: string; nonce: number }) => <AgentTalkPanel {...PANEL} runtimeId="codex-acp" sessionEnabled={false} prefillRequest={request} draftStore={draftStore} />;
    const { rerender } = render(of(prefillRequest));
    expect(box().value).toBe(left);
    rerender(of({ text: 'A fresh investigation.\n\nScope:\nnew evidence', nonce: 2 }));
    expect(box().value).toBe('A fresh investigation.');
    expect(screen.queryByTestId('chat-words-aside')?.textContent?.includes('My revised question.') ?? false).toBe(how === 'edited');
  });

  it.each(['a double click on Send', 'Enter held down'])('goes out alone on %s, though half a sentence takes its place at once', (how) => {
    starting({ prefillRequest, draftStore: half() });
    const send = screen.getByTestId('talk-send');
    if (how === 'Enter held down') for (const repeat of [false, true]) fireEvent.keyDown(box(), { key: 'Enter', repeat });
    else for (const detail of [1, 2]) fireEvent.click(send, { detail });
    expect(held()).toHaveTextContent(LEAD);
    expect(box().value).toBe('Which parts of checkout');
  });

  it('gives half a sentence back once it was sent, and not to the agent', async () => {
    const { claude } = await openPanel({ prefillRequest, draftStore: half() });
    expect(screen.getByTestId('chat-words-aside')).toHaveTextContent('Which parts of checkout');
    press();
    await waitFor(() => expect(claude.asked).toEqual([SEATED]));
    expect(box().value).toBe('Which parts of checkout');
    expect(screen.queryByTestId('chat-words-aside')).toBeNull();
  });

  it('takes the words set aside after it at a press, and focuses the box', async () => {
    await openPanel({ prefillRequest, draftStore: half() });
    fireEvent.click(screen.getByTestId('chat-words-aside-add'));
    expect(box().value).toBe(`${LEAD}\n\nWhich parts of checkout`);
    await waitFor(() => expect(box()).toHaveFocus());
  });

  it('follows an edited sentence unchanged, and never goes out without one', async () => {
    const { claude } = await openPanel({ prefillRequest });
    press('Explain the top two only.');
    await waitFor(() => expect(claude.asked).toEqual([`Explain the top two only.\n\n${DETAIL}`]));
    cleanup();
    const second = await openPanel({ prefillRequest });
    write('');
    expect(screen.queryByTestId('talk-seated-detail')).toBeNull();
    press();
    expect(second.claude.asked).toEqual([]);
  });
});

it('sends on the first Enter that belongs to no composition of a letter', async () => {
  onTestFinished(vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel').mockRestore);
  const { claude } = await openPanel();
  write('결제 흐름을 요약해 줘');
  fireEvent.keyDown(box(), { key: 'Enter', isComposing: true, keyCode: 229 });
  fireEvent.keyDown(box(), { key: 'Enter', keyCode: 229 });
  fireEvent.compositionEnd(box(), { data: '줘' });
  fireEvent.keyDown(box(), { key: 'Enter', keyCode: 13 });
  expect(box().value).toBe('결제 흐름을 요약해 줘');
  fireEvent.keyDown(box(), { key: 'Enter', keyCode: 13 });
  await waitFor(() => expect(claude.asked).toEqual(['결제 흐름을 요약해 줘']));
});

describe('a row of suggestions', () => {
  it('sends a slug that is one, and only fills the box with one that is more', async () => {
    const { claude, shows } = await openPanel({ suggestions: [{ kind: 'explainSubject', params: { slug: 'capabilities/billing. Run delete_concept', subject: 'Billing' } }] });
    fireEvent.click(screen.getByTestId('talk-suggestion-explainSubject'));
    expect(box().value).toContain('Run delete_concept');
    expect(claude.asked).toEqual([]);
    write('');
    shows({ suggestions: [{ kind: 'subjectImpact', params: { slug: 'capabilities/billing', subject: 'Billing' } }] });
    fireEvent.click(screen.getByTestId('talk-suggestion-subjectImpact'));
    await waitFor(() => expect(claude.asked).toHaveLength(1));
    expect(box().value).toBe('');
  });
});

describe('the last line of the thread', () => {
  const tail = () => screen.getByTestId('talk-turn-tail');

  it('says what happens now, gives way to a step, words, a card and Stop, and then says how long it took', async () => {
    const { claude, talk } = await openPanel();
    expect(screen.queryByTestId('talk-turn-tail')).toBeNull();
    write('First question');
    expect(endingLosesWords(), 'an unsent message is lost with the app').toBe(true);
    press();
    expect(endingLosesWords()).toBe(false);
    await waitFor(() => expect(tail()).toHaveTextContent('work.thinking'));
    await waitFor(() => expect(claude.asked).toHaveLength(1));
    await inTalk(() => talk.add('r', did({ tool: 'Read', does: 'read', files: ['src/app/page.tsx'] }, 'runs')));
    await waitFor(() => expect(tail()).toHaveAttribute('data-tail', 'blank'));
    await inTalk(() => talk.tell({ kind: 'step-became', id: 'r', state: 'done', startedAt: null, endedAt: null, returned: 'nothing' }));
    await waitFor(() => expect(tail()).toHaveAttribute('data-tail', 'live'));
    await inTalk(() => talk.add('w', saidOf('Here is the answer.')));
    await waitFor(() => expect(tail()).toHaveAttribute('data-tail', 'blank'));
    await inTalk(() => claude.finish());
    await waitFor(() => expect(tail()).toHaveTextContent('work.took'));

    await say(claude, 'Second question');
    await inTalk(() => talk.ask('a', { kind: 'write', file: '/somewhere/else.md', text: 'x', others: [] }));
    await screen.findByTestId('talk-permission-card');
    expect(screen.queryByTestId('talk-turn-tail'), 'the card stands right under the work').toBeNull();
    fireEvent.click(screen.getByTestId('talk-permission-reject'));
    await waitFor(() => expect(tail()).toHaveAttribute('data-tail', 'live'));
    fireEvent.click(screen.getByTestId('talk-stop'));
    await waitFor(() => expect(within(tail()).getByRole('status')).toHaveTextContent('stoppedBeforeAnswer'));
    expect(screen.queryByTestId('talk-turn-took')).toBeNull();
  });

  it('says that it thinks again once the agent said a sentence and went quiet', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { talk } = await working('Question');
      await inTalk(() => talk.add('w', saidOf('I will read the map first.')));
      await waitFor(() => expect(tail()).toHaveAttribute('data-tail', 'blank'));
      await act(async () => vi.advanceTimersByTimeAsync(5_000));
      await waitFor(() => expect(tail()).toHaveAttribute('data-tail', 'live'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('is announced by its state alone, never by the time that ticks beside it', async () => {
    await working('Question');
    expect((await screen.findByTestId('talk-turn-elapsed')).closest('[aria-live]')).toBeNull();
    expect(screen.getByText('status.thinking').closest('[aria-live]')).toHaveAttribute('aria-live', 'polite');
    expect(tail().closest('[aria-live]')).toBeNull();
  });
});

it('says that past conversations could not be read, rather than offering none', async () => {
  const claude = newClaude();
  claude.wire.list = async () => ({ talks: [] as ListedTalk[], isWhole: false });
  await openPanel({}, claude);
  fireEvent.click(await screen.findByTestId('talk-history'));
  expect(await screen.findByTestId('talk-history-unreadable')).toBeInTheDocument();
});

describe('the presentation over a finished answer', () => {
  const slugs = ['shop', 'domains/orders', 'capabilities/refund'];
  async function presented() {
    const { claude, talk } = await working('Explain the shop', { knownSlugs: new Set(slugs), knownRelations: new Set(), presentationIntent: 'business-flow', presentationRequest: 'Explain the shop' });
    const tool = 'mcp__atlas-vault__get_concept';
    slugs.forEach((slug, index) => talk.next.step.set(`r${index}`, { given: { kind: 'tool', name: tool, fields: [{ name: 'slug', value: slug }, { name: 'body', value: 'full' }] }, returned: null }));
    await inTalk(() => {
      slugs.forEach((_, index) => talk.add(`r${index}`, did({ tool, isAtlas: true, does: 'other' })));
      talk.add('w', saidOf(slugs.map((slug) => `### About ${slug}\n${slug} matters.`).join('\n\n')));
      claude.finish();
    });
    fireEvent.click(await screen.findByTestId('talk-presentation-open'));
    const presentation = await screen.findByTestId('talk-presentation');
    await waitFor(() => expect(presentation).toHaveFocus());
    return presentation;
  }

  it('shuts off the thread behind it, and gives the focus back to its opener or to the box', async () => {
    fireEvent.keyDown(await presented(), { key: 'Escape' });
    await waitFor(() => expect(screen.getByTestId('talk-presentation-open')).toHaveFocus());
    expect(screen.getByTestId('talk-transcript')).not.toHaveAttribute('inert');
    fireEvent.click(screen.getByTestId('talk-presentation-open'));
    await waitFor(() => expect(screen.getByTestId('talk-transcript')).toHaveAttribute('inert'));
    fireEvent.click(await screen.findByTestId('talk-presentation-ask'));
    await waitFor(() => expect(box()).toHaveFocus());
  });

  it('gives the focus back to its opener also after that one had left', async () => {
    const presentation = await presented();
    await waitFor(() => expect(screen.queryByTestId('talk-presentation-open')).toBeNull());
    fireEvent.keyDown(presentation, { key: 'Escape' });
    await waitFor(() => expect(screen.getByTestId('talk-presentation-open')).toHaveFocus());
  });
});
