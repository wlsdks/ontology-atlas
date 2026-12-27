/** A write of the map over the talk: what its card and the map show, how it is answered or put off, what is told of it afterwards, and what a conversation of before says. */
import { act, fireEvent, screen, waitFor as whenDrawn } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { box, inTalk, newClaude, openPanel, panel, press, resetPanel, say, stands, waitFor, working, write, type PanelProps } from '@/tests/helpers/panel-over-talk';
import type { TaskBaselineCaptureResult } from '@/features/agent-talk';
import type { TalkView } from '@/shared/contract/task-asks';
import { askedOf, did, lineOf, saidOf, turnOf } from '@/shared/lib/agent-chat/talk/talk.fixture';
import type { AgentWorkReceipt } from '@/shared/lib/meaning-transition/agent-work-receipt';
import type { StandinTalk } from '@/tests/helpers/standin-talk';

import type { TalkOntologyRelationPreview } from './chat-panel/chat-panel-props';

afterEach(async () => {
  vi.useRealTimers();
  await resetPanel();
});

/** Asks for a write of the map, whose step stands in the thread. */
const asksFor = (talk: StandinTalk, id: string, tool: string, given: Record<string, unknown>) => inTalk(() => {
  const name = `mcp__atlas-vault__${tool}`;
  const fields = Object.entries(given).map(([key, value]) => ({ name: key, value: typeof value === 'string' ? value : JSON.stringify(value) }));
  talk.add(`step-${id}`, did({ tool: name, isAtlas: true, does: 'other' }, 'runs'));
  talk.ask(id, { kind: 'tool', name, fields }, { isAtlas: true });
});
const ends = (talk: StandinTalk, id: string) => inTalk(() => talk.tell({ kind: 'step-became', id: `step-${id}`, state: 'done', startedAt: null, endedAt: null, returned: 'nothing' }));
const allow = async () => fireEvent.click(await screen.findByTestId('talk-permission-allow'));
const reject = async () => fireEvent.click(await screen.findByTestId('talk-permission-reject'));
const REFUND = { slug: 'capabilities/refund', expected_mtime: 100, body: 'Incorrect unconditional refund' };
const RELATION = { from: 'capabilities/contextual-editing', to: 'domains/graph-modeling', type: 'depends_on', why: 'It follows the graph.' };

describe('a relation the agent proposes', () => {
  async function proposing() {
    const drawn: (TalkOntologyRelationPreview | null)[] = [];
    const { talk } = await working('Add the relation.', { onOntologyRelationPreviewChange: (preview) => drawn.push(preview) });
    return { talk, drawn, last: () => drawn.at(-1) };
  }
  const line = { sourceSlug: RELATION.from, targetSlug: RELATION.to, relationType: 'depends_on' };

  it('is drawn on the map, turns solid before the answer goes, and goes once its own step ended', async () => {
    const { talk, last } = await proposing();
    await asksFor(talk, 'a', 'add_relation', RELATION);
    await waitFor(() => expect(last()).toEqual({ ...line, phase: 'draft' }));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await inTalk(() => fireEvent.click(screen.getByTestId('talk-permission-allow')));
    expect(last()).toEqual({ ...line, phase: 'committing' });
    expect(talk.did.answers, 'a quick write would end before the line turned solid').toEqual([]);
    await inTalk(() => vi.runOnlyPendingTimers());
    vi.useRealTimers();
    await waitFor(() => expect(talk.answersTo('a')).toEqual(['allow-once']));
    await inTalk(() => talk.add('other', did({ tool: 'Read', does: 'read', files: ['a.md'] })));
    expect(last()?.phase).toBe('committing');
    await ends(talk, 'a');
    await waitFor(() => expect(last()).toBeNull());
  });

  it('is taken off the map at once where it is refused', async () => {
    const { talk, drawn, last } = await proposing();
    await asksFor(talk, 'a', 'add_relation', RELATION);
    await waitFor(() => expect(last()?.phase).toBe('draft'));
    await reject();
    await waitFor(() => expect(last()).toBeNull());
    expect(drawn.some((preview) => preview?.phase === 'committing')).toBe(false);
    await waitFor(() => expect(talk.answersTo('a')).toEqual(['refuse']));
  });

  it('is one of several, each shown, of which the map draws the one that is picked', async () => {
    const { talk, last } = await proposing();
    await asksFor(talk, 'a', 'add_relations', { relations: [{ from: 'capabilities/a', to: 'domains/one', type: 'depends_on', why: 'First.' }, { from: 'capabilities/b', to: 'domains/two', type: 'contains', why: 'Second.' }] });
    fireEvent.click(await screen.findByTestId('task-review-depth-details'));
    expect(screen.getAllByTestId('talk-ontology-change-item').map((row) => /domains\/(?:one|two)/.exec(row.textContent ?? '')?.[0])).toEqual(['domains/one', 'domains/two']);
    await waitFor(() => expect(last()?.targetSlug).toBe('domains/one'));
    fireEvent.click(screen.getByTestId('talk-ontology-change-item-1'));
    await waitFor(() => expect(last()?.targetSlug).toBe('domains/two'));
    fireEvent.click(screen.getByTestId('task-review-depth-summary'));
    expect(screen.getByTestId('task-review-summary')).toHaveTextContent('Second.');
    expect(screen.getByTestId('task-review-batch-remaining')).toHaveTextContent('1');
  });
});

describe('a proposed write', () => {
  it('lists every concept of many, and one answer is to all of them', async () => {
    const { talk } = await working();
    await asksFor(talk, 'a', 'add_concepts', { concepts: [{ slug: 'domains/orders', kind: 'domain', title: 'Orders' }, { slug: 'capabilities/create-order', kind: 'capability', title: 'Create Order', domain: 'domains/orders' }] });
    fireEvent.click(await screen.findByTestId('task-review-depth-details'));
    const rows = screen.getAllByTestId('talk-ontology-change-item');
    expect(rows).toHaveLength(2);
    expect(rows[1]).toHaveTextContent('capabilities/create-order');
    expect(talk.did.answers).toEqual([]);
    await allow();
    await waitFor(() => expect(talk.answersTo('a')).toEqual(['allow-once']));
  });

  it('is refused by a correction, which stands in the box after the words there and is sent by the person alone', async () => {
    const { claude, talk } = await working('Keep the refund exception');
    await asksFor(talk, 'a', 'patch_concept', REFUND);
    await screen.findByTestId('task-review-correct');
    write('My unrelated draft');
    fireEvent.click(screen.getByTestId('task-review-correct'));
    await waitFor(() => expect(talk.answersTo('a')).toEqual(['refuse']));
    expect(box().value).toContain('My unrelated draft\n\npermission.correctionDraft:');
    expect(box().value).toContain('capabilities/refund');
    expect(claude.asked).toHaveLength(1);
    await inTalk(() => claude.finish());
    await stands('ready');
    await say(claude, 'Correct it: refund only after capture.');
    await asksFor(talk, 'b', 'patch_concept', { ...REFUND, body: 'Refund only after capture.' });
    fireEvent.click(await screen.findByTestId('task-review-depth-details'));
    await whenDrawn(() => expect(screen.getByTestId('talk-ontology-change-review')).toHaveTextContent('Refund only after capture.'));
    expect(talk.did.answers).toHaveLength(1);
  });

  it('is put off without an answer, and taken up again', async () => {
    const { talk } = await working();
    await asksFor(talk, 'a', 'patch_concept', REFUND);
    fireEvent.click(await screen.findByTestId('task-review-defer'));
    expect(screen.getByTestId('talk-permission-deferred')).toBeInTheDocument();
    expect(screen.queryByTestId('talk-permission-allow')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'permission.resumeReview' }));
    expect(talk.did.answers).toEqual([]);
    await reject();
    await waitFor(() => expect(talk.answersTo('a')).toEqual(['refuse']));
  });

  it('that was put off is refused by Stop, and the next one of the same step is not put off', async () => {
    const { claude, talk } = await working();
    await asksFor(talk, 'a', 'patch_concept', REFUND);
    fireEvent.click(await screen.findByTestId('task-review-defer'));
    fireEvent.click(screen.getByTestId('talk-stop'));
    await waitFor(() => expect(talk.answersTo('a')).toEqual(['refuse']));
    await stands('ready');
    await say(claude, 'Another one.');
    await inTalk(() => talk.ask('b', { kind: 'tool', name: 'mcp__atlas-vault__patch_concept', fields: [{ name: 'slug', value: 'capabilities/refund' }] }, { isAtlas: true, step: 'step-a' }));
    expect(await screen.findByTestId('talk-permission-allow')).toBeInTheDocument();
    expect(screen.queryByTestId('talk-permission-deferred')).toBeNull();
  });

  it('that waited behind another opens as a card of its own, with the focus on its title', async () => {
    const { talk } = await working();
    await asksFor(talk, 'a', 'patch_concept', { slug: 'capabilities/first', frontmatter: { title: 'First' } });
    await asksFor(talk, 'b', 'patch_concept', { slug: 'capabilities/second', frontmatter: { title: 'Second' } });
    await waitFor(() => expect(screen.getByTestId('task-review-scope')).toHaveTextContent('capabilities/first'));
    const first = screen.getByTestId('talk-permission-card');
    await allow();
    await waitFor(() => expect(screen.getByTestId('task-review-scope')).toHaveTextContent('capabilities/second'));
    const second = screen.getByTestId('talk-permission-card');
    expect(second).not.toBe(first);
    expect(second).not.toHaveAttribute('inert');
    await waitFor(() => expect(second.querySelector('#talk-permission-title')).toHaveFocus());
    expect(talk.did.answers.map(({ ask }) => ask)).toEqual(['a']);
  });

  it('is said in words to wait for the person', async () => {
    const { talk } = await working();
    const badge = () => document.querySelector('[data-talk-status-badge]')?.getAttribute('data-talk-status-badge');
    expect(badge()).toBe('thinking');
    await asksFor(talk, 'a', 'add_relation', RELATION);
    await waitFor(() => expect(badge()).toBe('awaiting'));
    expect(panel()).toHaveAttribute('data-talk-status', 'thinking');
  });

  it('is told of with the answer and what became of it', async () => {
    const receipts: AgentWorkReceipt[] = [];
    const { talk } = await working('Tidy the relations.', { onWorkReceipt: (receipt) => receipts.push(receipt) });
    await asksFor(talk, 'a', 'add_relation', RELATION);
    await allow();
    await waitFor(() => expect(receipts.at(-1)).toMatchObject({ request: 'Tidy the relations.', tool: 'add_relation', decision: 'allowed', result: 'pending' }));
    await ends(talk, 'a');
    await waitFor(() => expect(receipts.at(-1)?.result).toBe('completed'));
    expect(receipts.at(-1)?.items[0]?.relation?.to).toBe(RELATION.to);
    receipts.length = 0;
    await asksFor(talk, 'b', 'add_concept', { slug: 'capabilities/not-created', kind: 'capability', title: 'Not Created' });
    await reject();
    await waitFor(() => expect(receipts).toMatchObject([{ decision: 'rejected', result: 'not-run', tool: 'add_concept' }]));
  });
});

it('says of an answer that was stopped in the middle that it was, right under it and as quietly once the next one began', async () => {
  const { claude, talk } = await working('Read the wiki');
  await inTalk(() => talk.add('w', saidOf('Reading…')));
  fireEvent.click(screen.getByTestId('talk-stop'));
  await stands('ready');
  const live = screen.getByTestId('talk-turn-stopped');
  expect(live).toHaveTextContent('stoppedMidway');
  await say(claude, 'Go on');
  expect(screen.queryByTestId('talk-turn-stopped')).toBeNull();
  const kept = document.querySelector('[data-notice="turn-stopped"]')!;
  expect([...kept.classList].filter((name) => !live.classList.contains(name))).toEqual([]);
  const told = [...document.querySelectorAll('[data-talk-entry]')].map((entry) => entry.textContent ?? '');
  expect(told.findIndex((text) => text.includes('stoppedMidway'))).toBe(told.findIndex((text) => text.includes('Go on')) - 1);
});

it('sends a message only once the state of the map before it was read', async () => {
  let isRead = () => {};
  const nothing = { status: 'unavailable', capturedAt: 'now', vaultId: '/vault', scope: { requestedSlugs: [], capturedSlugs: [] }, counts: { requested: 0, captured: 0, bytes: 0 }, sourceUnavailableReasons: [], reasons: ['empty_scope'], documents: [], meaningBasis: null, sourceBasis: null } as TaskBaselineCaptureResult;
  const captureTaskBaseline = vi.fn(() => new Promise<TaskBaselineCaptureResult>((resolve) => { isRead = () => resolve(nothing); }));
  const { claude } = await openPanel({ captureTaskBaseline });
  press('Review this task');
  await waitFor(() => expect(captureTaskBaseline).toHaveBeenCalledTimes(1));
  expect(claude.asksToOpen).toBe(0);
  await act(async () => isRead());
  await waitFor(() => expect(claude.asked).toEqual(['Review this task']));
});

it('tells once of a step that ended, also where its turn ends in the same moment', async () => {
  const observed: { id: string; status: string }[] = [];
  const { claude, talk } = await working('Read once', { onTerminalToolObservation: (event) => observed.push(event) });
  await inTalk(() => talk.add('first', did({ tool: 'Read', does: 'read', files: ['a.md'] }, 'runs')));
  expect(observed).toEqual([]);
  await inTalk(() => talk.tell({ kind: 'step-became', id: 'first', state: 'done', startedAt: null, endedAt: null, returned: 'nothing' }));
  await waitFor(() => expect(observed).toMatchObject([{ id: 'first', status: 'completed' }]));
  await inTalk(() => { talk.add('last', did({ tool: 'Read', does: 'read', files: ['b.md'] })); claude.finish(); });
  await stands('ready');
  expect(observed.map(({ id }) => id)).toEqual(['first', 'last']);
});

describe('a conversation of before', () => {
  const read = did({ tool: 'mcp__atlas-vault__get_concept', isAtlas: true, does: 'other' });
  const told: Partial<TalkView> = { turns: [turnOf('one', { ended: { kind: 'whole' } })], lines: [lineOf('p', askedOf('What takes money?')), lineOf('r', read), lineOf('w', saidOf('A charge does.'))] };
  async function goesOn(shows: Partial<TalkView>, props: Partial<PanelProps> = {}) {
    const claude = newClaude();
    claude.talk.keep('c-1', shows, { words: 'What takes money?' });
    for (const id of ['r', 'again']) claude.talk.next.step.set(id, { given: { kind: 'tool', name: 'mcp__atlas-vault__get_concept', fields: [{ name: 'slug', value: 'capabilities/charge' }] }, returned: null });
    return openPanel({ resumeLatest: true, ...props }, claude);
  }

  it('moves no map and records no work, and what follows does again', async () => {
    const heard = { onMapIntent: vi.fn(), onWorkReceipt: vi.fn(), onTerminalToolObservation: vi.fn(), onTurnStarted: vi.fn(() => null) };
    const { claude, talk } = await goesOn(told, { ...heard, knownSlugs: new Set(['capabilities/charge']) });
    expect(await screen.findByText('A charge does.')).toBeInTheDocument();
    for (const [name, called] of Object.entries(heard)) expect(called, name).not.toHaveBeenCalled();
    await say(claude, 'And what pays it back?');
    await inTalk(() => talk.add('again', read));
    await waitFor(() => expect(heard.onMapIntent).toHaveBeenCalledWith({ kind: 'focus', slug: 'capabilities/charge', toolCallId: 'again' }));
    expect(heard.onTerminalToolObservation).toHaveBeenCalledTimes(1);
  });

  it('says of a last request that it has no answer, until the next one is sent', async () => {
    const { claude } = await goesOn({ turns: [...told.turns!, turnOf('two', { ended: { kind: 'whole' } })], lines: [...told.lines!, lineOf('q', askedOf('Write it down.'), 'two')] });
    expect(await screen.findByTestId('talk-turn-unanswered')).toBeInTheDocument();
    await say(claude, 'Again, please.');
    expect(screen.queryByTestId('talk-turn-unanswered')).toBeNull();
  });
});
