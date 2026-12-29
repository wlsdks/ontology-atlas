import type { CutOffAct } from '@/shared/lib/acts/tauri-cut-off-acts';
import { cutOffAddress } from '../model/for-you-row-address';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { toast } from 'sonner';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { LocalVaultProvider } from '@/entities/vault-session';
import { chatWaits } from '@/shared/lib/agent-chat/chat-waits';
import type { HarnessImproveKeptRow, HarnessImproveProposal } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { ToastProvider } from '@/shared/ui';
import { waitFor } from '@/tests/helpers/wait-for';

import enMessages from '../../../../messages/en.json';
import type { RowDocument } from '@/shared/lib/vault-folder/native-vault/tauri-for-you';
import type { AnswerTurn } from '@/widgets/agent-talk-panel';
import { forYouRowKey, type ForYouAskRow, type ForYouQuestionRow, type ForYouRow } from '../model/for-you-row';
import type { ComponentProps } from 'react';
import type { ForYouHarnessActions, ForYouSourceReads } from '../model/use-for-you-sources';
import { QUESTIONS_FIRST } from './ForYouQueue';
import { ForYouView } from './ForYouView';
import type { KeptAnswers } from '../model/use-kept-answers';
import type { ForYouAnswers } from './question/QuestionStage';
import { GROUP_PAGE } from './ForYouQueue';

vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));
vi.mock('@tanstack/react-router', async (original) => ({ ...(await original<object>()), useNavigate: () => vi.fn() }));

/** A wide page, which jsdom does not lay out: all of it stands but the button that brings the queue on a narrow one. */
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function offsetParent(this: HTMLElement) {
    return this.closest('[data-testid="page-list-button"]') ? null : document.body;
  });
});

afterEach(async () => {
  // Sonner unmounts a dismissed toast 200 ms after marking it removed; that must happen while the DOM still exists.
  await waitFor(() => expect(document.querySelector('[data-sonner-toast][data-removed="true"]')).toBeNull());
  cleanup();
  toast.dismiss();
});

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = 30 * DAY + 12 * HOUR;

/** Improve's proposal payload, field for field (`tauri-harness-improve.ts`). */
function proposal(kind: HarnessImproveProposal['kind'], problem: Partial<HarnessImproveProposal['problem']>, overrides: Partial<HarnessImproveProposal> = {}): HarnessImproveProposal {
  return {
    kind,
    netShare: 0.06,
    cost: { tokens: 310_000, minutes: null, share: 0.06 },
    problem: { count: null, total: null, sessions: null, messages: null, calls: null, contextTokens: null, sizeChars: null, tool: null, minutes: null, longestMinutes: null, ...problem },
    evidence: [],
    learning: null,
    triggerAtMs: NOW - 7 * DAY,
    file: `atlas-${kind}.md`,
    bytesAdded: 132,
    ...overrides,
  };
}

const longSession = proposal('longSession', { count: 4, total: 12, messages: 21, contextTokens: 310_000 }, {
  evidence: [{ session8: '3f2a9c01', atMs: NOW - 8 * DAY, agent: null, figure: 41_000 }],
});
const waitTurns = proposal('waitTurns', { sessions: 6, turns: 38, largest: 12 });
const overlap = proposal('overlap', { sessions: 9, minutes: 14, peak: 4 });

const calm: ForYouSourceReads = {
  asks: [],
  sessions: { status: 'ready', rows: [] },
  vault: { status: 'ready', rows: [] },
  harness: { status: 'ready', rows: [] },
  cutOff: { status: 'ready', rows: [], project: { openFolder: null, codeFolder: null } },
  working: null,
  ledger: null,
  toReview: { kind: 'none', raised: new Set() },
  settled: [],
};

const question = { kind: 'question' as const, slug: 'capabilities/cache', line: 3, statement: 'Is the cache shared?', name: 'Cache', domain: 'Storage', document: null };

/** What a read says of a question's document. */
const cacheDocument: RowDocument = {
  slug: 'capabilities/cache',
  definition: 'Keeps the last answer (`src/cache/store.ts:12`) for `cache.ts` readers.',
  excludes: ['Eviction'],
  includes: ['Reads', 'Writes'],
  unverified: [{ line: 9, statement: 'Its size was not read.' }],
  path: 'src/cache/store.ts',
};

const waiting: ForYouSourceReads = {
  ...calm,
  asks: [{ kind: 'ask', key: 's:1', agent: 'Claude', action: 'execute', target: 'pnpm checks:changed', command: 'pnpm checks:changed', cwd: '/repo/app', path: null, card: null, answer: 'there', request: 'Tidy the docs', since: NOW - 3_600_000, door: { to: '/$locale/topology/' } }],
  sessions: { status: 'ready', rows: [{ kind: 'session', worktreeId: 'w', worktree: 'feat-a', branch: 'feat/a', path: '/repo/.claude/worktrees/feat-a', state: 'answer', firstSeenMs: NOW - 60_000 }] },
  vault: {
    status: 'ready',
    rows: [question, { kind: 'kept', slug: 'capabilities/billing', note: null, questions: [{ line: 4, statement: 'Who owns refunds?' }, { line: 7, statement: 'Which currency?' }], name: 'Billing', domain: null, document: null }],
  },
  harness: { status: 'ready', rows: [longSession] },
};

/** No answer under way, and an agent free to write one. */
const keptAnswers = (next: Partial<KeptAnswers> = {}): KeptAnswers => ({
  draftOf: () => '', onDraft: vi.fn(), landedOf: () => null, busyOf: () => false, refusedOf: () => null, onWrite: vi.fn(), onUndo: vi.fn(), onDecided: vi.fn(), onNextQuestion: vi.fn(), ...next,
});
const answersOf = (next: Partial<ForYouAnswers> = {}): ForYouAnswers => ({
  kept: keptAnswers(),
  agent: 'Claude Code', folder: 'free', turnOf: () => null, draftOf: () => '', onDraft: vi.fn(), onEnterField: vi.fn(), onDiscard: vi.fn(), onRestore: vi.fn(), onMove: vi.fn(), onSend: vi.fn(), onMoveOn: vi.fn(), onDone: vi.fn(), onCancel: vi.fn(), onStop: vi.fn(),
  onUndo: vi.fn(), onOpenDocument: vi.fn(), conversationDoorOf: () => vi.fn(), onConnect: vi.fn(), ...next,
});

function renderView(reads: ForYouSourceReads, options: { onOpen?: (row: ForYouRow) => void; onDismiss?: (row: ForYouRow) => void; harnessActions?: ForYouHarnessActions; answers?: ForYouAnswers; initialKey?: ComponentProps<typeof ForYouView>['initialKey'] } = {}) {
  const view = (next: ForYouSourceReads, answers = options.answers ?? answersOf()) => (
    <IntlProvider locale="en" messages={enMessages} timeZone="UTC">
      <LocalVaultProvider>
      <ToastProvider>
        <ForYouView state="ready" reads={next} nowMs={NOW} onOpen={options.onOpen ?? (() => undefined)} onDismiss={options.onDismiss ?? (() => undefined)} respond={chatWaits.respond} answers={answers} initialKey={options.initialKey} harnessActions={options.harnessActions} />
      </ToastProvider>
      </LocalVaultProvider>
    </IntlProvider>
  );
  const rendered = render(view(reads));
  return { ...rendered, update: (next: ForYouSourceReads, answers?: ForYouAnswers) => rendered.rerender(view(next, answers)) };
}

const shownRows = () => screen.getAllByTestId('for-you-row').filter((row) => row.closest('[data-row-phase="leave"]') === null);
const rowTitles = () => shownRows().map((row) => row.querySelector('[data-row-title]')?.textContent);
const stage = () => screen.getByTestId('for-you-detail');

describe('For you', () => {
  it('heads the queue with what waits by kind: stopped agents, then questions, then what is to decide, then proposals', () => {
    renderView(waiting);
    // With agents stopped, the head names them first and leaves the decisions' age out.
    expect(screen.getByTestId('for-you-head')).toHaveTextContent('2 agents are stopped · 1 question, 1 to decide and 1 memory proposal also waiting');
    expect(within(screen.getByTestId('for-you-group-stopped')).getByRole('heading', { level: 2 })).toHaveTextContent(`${enMessages.forYou.groupStopped}2`);
    expect(rowTitles()).toEqual([
      'Claude wants to run a command',
      'Claude Code waits for your answer in feat-a',
      'Is the cache shared?',
      'Who owns refunds?',
      enMessages.harnessImprove.kinds.longSession.title,
    ]);
    // A stopped agent is the strongest whatever its age; a week-old proposal leads its own group.
    expect(shownRows().map((row) => row.dataset.waitWeight ?? null)).toEqual(['stopped', 'stopped', null, null, 'week']);
    expect(screen.getAllByTestId('for-you-age').map((age) => age.querySelector('[data-age-tone]')?.getAttribute('data-age-tone'))).toEqual(['watch', 'watch', 'quiet']);
    expect(within(stage()).getByTestId('for-you-stop-clock').querySelector('[data-age-tone]')).toHaveAttribute('data-age-tone', 'watch');
    expect(shownRows()[0]).toHaveAttribute('aria-current', 'true');
  });

  it("claims no more about a session's wait than Atlas saw: no age in its first minute, then over it", () => {
    const seen = (ago: number): ForYouSourceReads => ({
      ...calm,
      sessions: { status: 'ready', rows: [{ kind: 'session', worktreeId: 'w', worktree: 'feat-a', branch: null, path: null, state: 'answer', firstSeenMs: ago }] },
    });
    const first = renderView(seen(NOW - 20_000));
    expect(screen.queryByTestId('for-you-age')).toBeNull();
    first.unmount();
    renderView(seen(Date.now()));
    expect(screen.getByTestId('for-you-stop-clock')).toHaveTextContent(enMessages.forYou.stoppedJustSeen);
    cleanup();
    renderView(seen(NOW - 180_000));
    expect(screen.getByTestId('for-you-age')).toHaveTextContent('over 3 minutes');
  });

  it('opens the first row on Enter while the focus is on the title, where arriving leaves it', () => {
    const onOpen = vi.fn();
    renderView({ ...calm, sessions: { status: 'ready', rows: [{ kind: 'session', worktreeId: 'w', worktree: 'feat-a', branch: null, path: null, state: 'answer', firstSeenMs: NOW - 180_000 }] } }, { onOpen });
    const title = document.createElement('h1');
    title.dataset.pageTitle = 'true';
    document.body.append(title);
    fireEvent.keyDown(title, { key: 'Enter' });
    title.remove();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it.each(['sessions', 'harness', 'vault'] as const)('says %s could not be read instead of saying nothing waits', (source) => {
    renderView({ ...calm, [source]: { status: 'failed' } });
    expect(screen.getByTestId('for-you-head')).toHaveTextContent(enMessages.forYou.head.unread);
    expect(within(screen.getByTestId('for-you-not-read')).getByRole('listitem')).toHaveAttribute('data-source', source);
    expect(screen.queryByTestId('for-you-calm')).toBeNull();
  });

  it.each(['sessions', 'harness'] as const)('says nothing waits only once %s have been read, and draws the rows it has meanwhile', (source) => {
    const reading: ForYouSourceReads = { ...calm, [source]: { status: 'pending' } };
    const { update } = renderView(reading);
    expect(screen.queryByTestId('for-you-calm')).toBeNull();
    expect(screen.getByTestId('for-you')).not.toHaveTextContent(enMessages.forYou.head.none);
    expect(screen.getByTestId('for-you')).toHaveAttribute('data-for-you-state', 'reading');
    update({ ...reading, vault: { status: 'ready', rows: [question] } });
    expect(rowTitles()).toEqual([question.statement]);
    update(calm);
    expect(screen.getByTestId('for-you-calm')).toBeInTheDocument();
    expect(screen.getByTestId('for-you-head')).toHaveTextContent(enMessages.forYou.head.none);
  });

  it('names three proposals by their own kind, each with its own fact, and says their shared age once', () => {
    renderView({ ...calm, harness: { status: 'ready', rows: [longSession, waitTurns, overlap] } });
    expect(rowTitles()).toEqual([
      enMessages.harnessImprove.kinds.longSession.title,
      enMessages.harnessImprove.kinds.waitTurns.title,
      enMessages.harnessImprove.kinds.overlap.title,
    ]);
    const subs = shownRows().map((row) => row.querySelector('[data-row-title]')?.nextElementSibling?.textContent);
    expect(subs).toEqual(['4 of 12 sessions grew too long', 'Waited by checking 38 times', 'Up to 4 heavy commands ran at once']);
    expect(screen.queryAllByTestId('for-you-age')).toEqual([]);
    expect(screen.getByTestId('for-you-group-age')).toHaveTextContent('All first proposed 7 days ago');
    expect(within(screen.getByTestId('for-you-group-harness')).getByRole('heading', { level: 2 })).toHaveTextContent(`${enMessages.forYou.groupHarness}3`);
    expect(screen.getByTestId('for-you-head')).toHaveTextContent('3 memory proposals waiting · the oldest from 7 days ago');
  });

  it('gives each proposal its own age when they were first proposed on different days', () => {
    renderView({ ...calm, harness: { status: 'ready', rows: [longSession, { ...waitTurns, triggerAtMs: NOW - 2 * DAY }] } });
    expect(screen.queryByTestId('for-you-group-age')).toBeNull();
    expect(screen.getAllByTestId('for-you-age').map((age) => age.textContent)).toEqual(['7 days', '2 days']);
  });

  it('gives each proposal its own age when one day first proposed them hours apart', () => {
    renderView({ ...calm, harness: { status: 'ready', rows: [{ ...longSession, triggerAtMs: NOW - 9 * HOUR }, { ...waitTurns, triggerAtMs: NOW - HOUR }] } });
    expect(screen.queryByTestId('for-you-group-age')).toBeNull();
    expect(screen.getAllByTestId('for-you-age').map((age) => age.textContent)).toEqual(['9 hours', '1 hour']);
  });

  it("puts a proposal's ask, its note as a new file, what keeping it does and its finding in a sentence on the stage", () => {
    const memoryPath = '/Users/me/.claude/projects/repo/memory';
    renderView({ ...calm, harness: { status: 'ready', rows: [longSession] }, ledger: { kept: [], dismissed: [], checkedAtMs: null, memoryPath, keepOffered: false } }, { harnessActions: { notNow: vi.fn(), restore: vi.fn(), keep: vi.fn(), undo: vi.fn() } });
    expect(within(stage()).getByTestId('for-you-ask')).toHaveTextContent(`${enMessages.harnessImprove.kinds.longSession.title}: add this note to Claude Code's memory?`);
    expect(within(stage()).getByTestId('for-you-rule')).toHaveTextContent(enMessages.harnessImprove.rules.newSession.body);
    expect(within(stage()).getByTestId('for-you-new-file')).toHaveAttribute('title', memoryPath);
    expect(within(stage()).getByTestId('for-you-yes')).toHaveTextContent(enMessages.forYou.consequence.improve);
    expect(within(stage()).getByTestId('for-you-action')).toHaveTextContent(enMessages.forYou.action.improve);
    expect(within(stage()).getByTestId('for-you-no')).toHaveTextContent('1.5 times');
    // The finding is Improve's sentence; where it happened and what it costs stand open under it.
    expect(within(stage()).getByTestId('for-you-evidence')).toHaveTextContent('the largest grew to 310K tokens of context over 21 messages.');
    expect(within(stage()).getByTestId('for-you-evidence-count')).toHaveTextContent('1 of 4 sessions');
    expect(within(stage()).getByTestId('for-you-evidence-sessions')).toHaveTextContent('3f2a9c01');
    expect(within(stage()).getByTestId('for-you-fact-cost')).toHaveTextContent('Last 7 days6% of all context tokens · 310K tokens');
    expect(within(stage()).getByTestId('for-you-bytes')).toHaveTextContent('MEMORY.md 1 line at the end of the index · every session start reads 132 bytes more');
    expect(within(stage()).queryByTestId('for-you-fact-learning')).toBeNull();
  });

  it('draws no evidence heading over no evidence, and scales each bar to the largest listed', () => {
    const row = (session8: string, figure: number) => ({ session8, atMs: NOW - DAY, agent: null, figure });
    renderView({ ...calm, harness: { status: 'ready', rows: [{ ...longSession, evidence: [] }, { ...waitTurns, evidence: [row('a', 12), row('b', 6)] }] } });
    expect(within(stage()).queryByText(enMessages.harnessImprove.evidence.title)).toBeNull();
    expect(within(stage()).queryByTestId('for-you-evidence-sessions')).toBeNull();
    fireEvent.keyDown(document.body, { key: 'j', code: 'KeyJ' });
    expect([...stage().querySelectorAll<HTMLElement>('[data-evidence-bar]')].map((bar) => bar.style.width)).toEqual(['100%', '50%']);
  });

  it('sets a proposal aside with N, selects the next row, and brings it back with Undo', async () => {
    const notNow = vi.fn(() => Promise.resolve());
    const restore = vi.fn(() => Promise.resolve());
    const { update } = renderView({ ...calm, harness: { status: 'ready', rows: [longSession, waitTurns] } }, { harnessActions: { notNow, restore, keep: vi.fn(), undo: vi.fn() } });
    fireEvent.keyDown(document.body, { key: 'n', code: 'KeyN' });
    expect(notNow).toHaveBeenCalledWith('longSession');
    expect(rowTitles()).toEqual([enMessages.harnessImprove.kinds.waitTurns.title]);
    expect(shownRows()[0]).toHaveAttribute('aria-current', 'true');

    fireEvent.click(await screen.findByRole('button', { name: enMessages.forYou.undo }));
    await act(() => Promise.resolve());
    expect(restore).toHaveBeenCalledWith('longSession');
    // Improve's read after the restore holds the proposal again.
    update({ ...calm, harness: { status: 'ready', rows: [longSession, waitTurns] } });
    expect(rowTitles()).toEqual([enMessages.harnessImprove.kinds.longSession.title, enMessages.harnessImprove.kinds.waitTurns.title]);
  });

  it('fires no key in a text field or during composition, and N only on a proposal', () => {
    const notNow = vi.fn(() => Promise.resolve());
    renderView({ ...calm, harness: { status: 'ready', rows: [longSession] } }, { harnessActions: { notNow, restore: vi.fn(), keep: vi.fn(), undo: vi.fn() } });
    const field = document.createElement('input');
    document.body.append(field);
    fireEvent.keyDown(field, { key: 'n', code: 'KeyN' });
    fireEvent.keyDown(document.body, { key: 'ㅜ', code: 'KeyN', isComposing: true });
    fireEvent.keyDown(document.body, { key: 'Process', code: 'KeyN', keyCode: 229 });
    expect(notNow).not.toHaveBeenCalled();
    field.remove();
    fireEvent.keyDown(document.body, { key: 'ㅜ', code: 'KeyN' });
    expect(notNow).toHaveBeenCalledWith('longSession');
    cleanup();

    const onQuestion = vi.fn(() => Promise.resolve());
    renderView({ ...calm, vault: { status: 'ready', rows: [question] }, harness: { status: 'ready', rows: [longSession] } }, { harnessActions: { notNow: onQuestion, restore: vi.fn(), keep: vi.fn(), undo: vi.fn() } });
    fireEvent.keyDown(document.body, { key: 'n', code: 'KeyN' });
    expect(onQuestion).not.toHaveBeenCalled();
  });

  it('walks rows with J and K, shows each kind its own stage, and opens the row with Enter', () => {
    const onOpen = vi.fn();
    renderView(waiting, { onOpen });
    expect(within(stage()).getByTestId('for-you-ask')).toHaveTextContent('May it run this command?');
    expect(within(stage()).getByTestId('for-you-artifact')).toHaveTextContent('/repo/app$pnpm checks:changed');
    expect(within(stage()).getByTestId('for-you-fact-task')).toHaveTextContent('The taskTidy the docs');
    expect(within(stage()).getByTestId('for-you-fact-reject')).toHaveTextContent('Claude does not run this command.');
    expect(within(stage()).getByTestId('for-you-action')).toHaveTextContent(enMessages.forYou.action.conversation);
    // Its conversation answers it, so nothing here allows or rejects.
    expect(within(stage()).getAllByRole('button')).toHaveLength(1);
    expect(within(stage()).getByTestId('for-you-stop-clock')).toHaveTextContent(/^Stopped [\d,]+ (minute|hour|day)s?$/);

    fireEvent.keyDown(document.body, { key: 'j', code: 'KeyJ' });
    // A session's card holds what the lists say, and says Atlas does not read what it asks.
    expect(within(stage()).getByTestId('for-you-ask')).toHaveTextContent('Waiting for an answer in feat-a');
    expect(within(stage()).getByTestId('for-you-fact-branch')).toHaveTextContent('feat/a');
    expect(within(stage()).getByTestId('for-you-fact-folder').querySelector('dd')).toHaveAttribute('title', '/repo/.claude/worktrees/feat-a');
    expect(within(stage()).getByTestId('for-you-fact-asks')).toHaveTextContent(enMessages.forYou.session.unread);
    expect(within(stage()).getByTestId('for-you-stop-clock')).toHaveTextContent(/^Stopped over /);
    fireEvent.keyDown(document.body, { key: 'j', code: 'KeyJ' });
    expect(within(stage()).getByTestId('for-you-quote')).toHaveTextContent('Is the cache shared?');
    expect(within(stage()).getByTestId('for-you-unread')).toHaveTextContent(enMessages.forYou.kept.unread);
    // Its document could not be read, so it is not answered here.
    expect(within(stage()).queryByTestId('answer-field')).toBeNull();
    expect(within(stage()).getByTestId('for-you-action')).toHaveTextContent(enMessages.forYou.action.document);

    fireEvent.keyDown(document.body, { key: 'j', code: 'KeyJ' });
    // The first thing to decide is the headline itself, and the rest stand under it.
    expect(within(stage()).getByTestId('for-you-ask')).toHaveTextContent('Who owns refunds?');
    expect(within(stage()).getByTestId('for-you-others')).toHaveTextContent('Which currency?');
    expect(within(stage()).getByTestId('for-you-action')).toHaveTextContent(enMessages.forYou.action.document);
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ kind: 'kept', slug: 'capabilities/billing' }));
  });

  it('takes the answer to a kept document in its card, and offers the mark and Undo once it is in', () => {
    const row = { kind: 'kept' as const, slug: 'capabilities/billing', note: null, questions: [{ line: 4, statement: 'Who owns refunds?' }], name: 'Billing', domain: 'Shop', document: cacheDocument };
    const reads = { ...calm, vault: { status: 'ready' as const, rows: [row] } };
    const kept = keptAnswers({ draftOf: () => 'The lead.' });
    const { update } = renderView(reads, { answers: answersOf({ kept }) });
    const field = within(stage()).getByTestId('answer-field');
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(field).toHaveFocus();
    expect(kept.onWrite).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: 'Enter', metaKey: true, ctrlKey: true });
    fireEvent.click(within(stage()).getByTestId('for-you-record'));
    expect(kept.onWrite).toHaveBeenCalledWith(expect.objectContaining({ slug: 'capabilities/billing' }));
    const landed = (passage: { line: number; text: string; marks: number[]; stamp: string; under: null } | null) => keptAnswers({ landedOf: () => ({ before: 'a', after: 'b', typed: 'The lead.', question: 'Who owns refunds?', passage }), onUndo: kept.onUndo, onDecided: kept.onDecided });
    update(reads, answersOf({ kept: landed({ line: 9, text: 'The lead.', marks: [], stamp: "(a person's answer, 2026-12-28)", under: null }) }));
    expect(within(stage()).getByTestId('for-you-landed')).toHaveTextContent(enMessages.forYou.turn.written);
    fireEvent.click(within(stage()).getByTestId('for-you-undo'));
    fireEvent.click(within(stage()).getByTestId('for-you-decided'));
    expect(kept.onUndo).toHaveBeenCalledOnce();
    expect(kept.onDecided).toHaveBeenCalledOnce();
    update(reads, answersOf({ kept: landed(null) }));
    expect(stage(), 'saved, and not called written').toHaveTextContent(enMessages.forYou.kept.unsure);
    expect(stage()).not.toHaveTextContent(enMessages.forYou.turn.written);
  });

  it('names what is to decide in the words of the document, and says when it has none or was not read', () => {
    const kept = (rest: object) => ({ ...calm, vault: { status: 'ready' as const, rows: [{ kind: 'kept' as const, slug: 'capabilities/billing', note: null, questions: [], name: 'Billing', domain: 'Shop', document: cacheDocument, ...rest }] } });
    const { update } = renderView(kept({ note: 'The law decides how long.', questions: [{ line: 4, statement: 'Who owns refunds?' }] }));
    expect(rowTitles()).toEqual(['The law decides how long.']);
    expect(within(stage()).getByTestId('for-you-ask')).toHaveTextContent('The law decides how long.');
    expect(within(stage()).getByTestId('for-you-others')).toHaveTextContent('Who owns refunds?');
    update(kept({}));
    expect(within(stage()).getByTestId('for-you-ask')).toHaveTextContent(enMessages.forYou.kept.nothing);
    update(kept({ document: null }));
    expect(within(stage()).getByTestId('for-you-ask')).toHaveTextContent(enMessages.forYou.kept.unread);
    expect(within(stage()).queryByTestId('for-you-unread')).toBeNull();
    expect(screen.getByTestId('for-you-head')).toHaveTextContent('1 to decide waiting');
  });

  it('swaps items without leaving two to read, and fades nothing for a new reading of the same one', async () => {
    const { update } = renderView(waiting);
    update({ ...waiting });
    expect(screen.queryByTestId('for-you-detail-leaving')).toBeNull();
    fireEvent.keyDown(document.body, { key: 'j', code: 'KeyJ' });
    expect(screen.getByTestId('for-you-detail-leaving').closest('[inert]')).not.toBeNull();
    expect(stage()).toHaveAttribute('data-row-kind', 'session');
    await waitFor(() => expect(screen.queryByTestId('for-you-detail-leaving')).toBeNull());
  });

  it('draws no stopped group with sessions only working, and says how many work', () => {
    renderView({ ...calm, working: ['main-4', 'feat-a', 'fix-b'], vault: { status: 'ready', rows: [question] } });
    expect(screen.queryByTestId('for-you-group-stopped')).toBeNull();
    expect(screen.getByTestId('for-you-watch')).toHaveTextContent('3 Claude Code sessions working · none stopped');
  });

  it('draws the other rows with one line naming Harness while its read fails, and its proposals once it reads again', () => {
    const { update } = renderView({ ...waiting, harness: { status: 'failed' } });
    expect(screen.getByTestId('for-you-not-read')).toHaveTextContent('Harness proposals could not be read just now. Harness shows why.');
    expect(screen.getByRole('link', { name: 'Harness shows why' })).toHaveAttribute('href', '/architecture/');
    expect(shownRows()).toHaveLength(4);
    expect(screen.queryByTestId('for-you-group-harness')).toBeNull();

    update(waiting);
    expect(screen.queryByTestId('for-you-not-read')).toBeNull();
    expect(shownRows()).toHaveLength(5);
    expect(screen.getByTestId('for-you-group-harness')).toBeInTheDocument();
  });

  it('keeps the waiting sessions of a late list under a line that says it was not read', () => {
    renderView({ ...waiting, sessions: { ...waiting.sessions, isLate: true } as ForYouSourceReads['sessions'] });
    expect(screen.getByTestId('for-you-not-read')).toHaveTextContent('Claude Code sessions could not be read just now.');
    expect(shownRows()).toHaveLength(5);
  });

  it.each([
    ['none was read before', { status: 'failed', refused: true }, 4],
    ['some are shown', { ...waiting.sessions, isLate: true, refused: true }, 5],
  ])('says why the sessions were not read while the system refuses its processes and %s', (_, sessions, rows) => {
    renderView({ ...waiting, sessions: sessions as ForYouSourceReads['sessions'] });
    expect(screen.getByTestId('for-you-not-read')).toHaveTextContent('Claude Code sessions could not be read just now, because Atlas could not read which programs run. Open Work.');
    expect(screen.getByRole('link', { name: 'Open Work' })).toHaveAttribute('href', '/work-status/');
    expect(shownRows()).toHaveLength(rows);
  });

  it('moves the selection to the next row when the selected one is settled', () => {
    const { update } = renderView(waiting);
    update({ ...waiting, asks: [] });
    expect(shownRows()[0]).toHaveTextContent('Claude Code waits for your answer in feat-a');
    expect(shownRows()[0]).toHaveAttribute('aria-current', 'true');
  });

  it('draws three questions, then forty more at a press', () => {
    const questions = Array.from({ length: GROUP_PAGE + 5 }, (_, line) => ({ kind: 'question' as const, slug: 'capabilities/cache', line, statement: `Question ${line}?`, name: null, domain: null, document: null }));
    renderView({ ...calm, vault: { status: 'ready', rows: questions } });
    expect(screen.getAllByTestId('for-you-row')).toHaveLength(QUESTIONS_FIRST);
    expect(screen.getByTestId('for-you-more-questions')).toHaveTextContent(`Show ${GROUP_PAGE} more`);
    fireEvent.click(screen.getByTestId('for-you-more-questions'));
    expect(screen.getAllByTestId('for-you-row')).toHaveLength(QUESTIONS_FIRST + GROUP_PAGE);
    // Questions carry no age until their documents say when they were asked.
    expect(screen.queryAllByTestId('for-you-age')).toEqual([]);
  });
});

describe('For you with nothing waiting', () => {
  const kept = (overrides: Partial<HarnessImproveKeptRow>): HarnessImproveKeptRow => ({
    keepId: 'k1', atMs: NOW - 9 * DAY, kind: 'waitTurns', file: 'atlas-wait.md', before: 6.3, beforeSessions: 12, after: 1.8, watching: null,
    verdict: { kind: 'helped', low: 4, high: 8, sessions: 15 }, edited: false, bytesAdded: 120, ...overrides,
  });

  it('says so alone, with the way to what still works', () => {
    const { update } = renderView({ ...calm, working: ['main-4', 'feat-a'] });
    expect(screen.getByTestId('for-you')).toHaveAttribute('data-for-you-state', 'calm');
    expect(screen.getByTestId('for-you-calm')).toHaveTextContent(enMessages.forYou.calm);
    expect(screen.getByTestId('for-you-calm-working')).toHaveTextContent('2 Claude Code sessions are working');
    expect(within(screen.getByTestId('for-you-calm-working')).getByRole('link')).toHaveAttribute('href', expect.stringContaining('/work-status'));
    expect(screen.queryByTestId('for-you-recent')).toBeNull();
    update({ ...calm, working: [] });
    expect(screen.queryByTestId('for-you-calm-working')).toBeNull();
  });

  it('lists what was settled lately, the newest first, and opens each in its document', () => {
    const answer = (slug: string, line: number, date: string) => ({ slug, line, text: `Settled on line ${line}.`, stamp: `(a person's answer, ${date})`, date, name: `Name of ${slug}`, domain: null });
    renderView({ ...calm, settled: [answer('capabilities/refund', 12, '1970-01-29'), answer('capabilities/cache', 4, '1970-01-20')] });
    expect(screen.getAllByTestId('for-you-recent-row').map((row) => row.textContent)).toEqual(['Settled on line 12.Name of capabilities/refundJan 29', 'Settled on line 4.Name of capabilities/cacheJan 20']);
    expect(screen.getAllByTestId('for-you-calm')).toHaveLength(1);
    expect(screen.getByTestId('for-you-settled')).toHaveTextContent('Name of capabilities/refund');
    const open = () => document.querySelector('[data-stage-phase="enter"] [data-testid="for-you-settled"]');
    fireEvent.keyDown(document.body, { key: 'j', code: 'KeyJ' });
    expect(open()).toHaveTextContent('Name of capabilities/cache');
    expect(document.querySelector('[data-settled-key][aria-current]')).toHaveFocus();
    fireEvent.keyDown(document.body, { key: 'k', code: 'KeyK' });
    expect(document.querySelector('[data-settled-key][aria-current]')).toHaveTextContent('Settled on line 12.');
  });

  it('points to Review, and never says nothing is left, while Review holds something', () => {
    const { update } = renderView({ ...calm, toReview: null });
    expect(screen.getByTestId('for-you')).toHaveAttribute('data-for-you-state', 'reading');
    update({ ...calm, toReview: { kind: 'due', total: 64, changed: 0, raised: new Set(), due: new Set(), untold: 0 } });
    expect(screen.getByTestId('for-you-calm')).toHaveTextContent('64 things are waiting in Review');
    expect(screen.getByTestId('for-you-to-review')).toHaveTextContent('Open Review');
    expect(screen.queryByText(enMessages.forYou.head.none)).toBeNull();
    update(calm);
    expect(screen.getByTestId('for-you-calm')).toHaveTextContent(enMessages.forYou.calm);
    expect(screen.queryByTestId('for-you-to-review')).toBeNull();
  });

  it('never says nothing needs the person while concepts could not be compared, and leads to Review', () => {
    const { update } = renderView({ ...calm, toReview: { kind: 'untold', untold: 65, raised: new Set() } });
    expect(screen.getByTestId('for-you-calm')).toHaveTextContent('65 concepts could not be compared with the code');
    expect(screen.getByTestId('for-you-to-review')).toHaveTextContent('Open Review');
    expect(screen.queryByText(enMessages.forYou.head.none)).toBeNull();
    update({ ...calm, toReview: { kind: 'due', total: 13, changed: 0, raised: new Set(), due: new Set(), untold: 46 } });
    expect(screen.getByTestId('for-you-calm')).toHaveTextContent('13 things are waiting in Review');
    expect(screen.getByTestId('for-you-untold')).toHaveTextContent('46 not compared with code');
  });

  it('says what came of each decision in a word and a sentence: judged, watched, put off', () => {
    renderView({
      ...calm,
      ledger: {
        kept: [kept({}), kept({ keepId: 'k2', atMs: NOW - DAY, kind: 'overlap', after: null, verdict: null, watching: 6 })],
        dismissed: [{ kind: 'bigOutput', mode: 'notNow', atMs: NOW - 12 * DAY, bar: null }],
        checkedAtMs: null,
        memoryPath: null,
        keepOffered: false,
      },
    });
    const [watched, judged, putOff] = screen.getAllByTestId('for-you-recent-row');
    expect(screen.getByTestId('for-you-recent')).toHaveTextContent(enMessages.forYou.recent);
    expect(judged).toHaveTextContent(enMessages.harnessImprove.kinds.waitTurns.title);
    expect(within(judged!).getByTestId('for-you-recent-outcome')).toHaveTextContent('It helped · Check-only turns fell from 6.3 to 1.8 per session');
    expect(within(watched!).getByTestId('for-you-recent-outcome')).toHaveTextContent('Watching · Judged after 9 more sessions');
    expect(within(putOff!).getByTestId('for-you-recent-outcome')).toHaveTextContent('Put off · Shown again if it grows');
  });
});

describe("Keep from Needs you: Improve's own Keep, pressed on the stage", () => {
  const keptRow = (keepId: string): HarnessImproveKeptRow => ({
    keepId, atMs: NOW, kind: 'longSession', file: 'atlas-long-session.md', before: null, beforeSessions: 0, after: null, watching: 0, verdict: null, edited: false, bytesAdded: 132,
  });
  const offered = (rows: HarnessImproveProposal[], keepOffered = true): ForYouSourceReads => ({
    ...calm,
    harness: { status: 'ready', rows },
    ledger: { kept: [], dismissed: [], checkedAtMs: NOW - 3_600_000, memoryPath: null, keepOffered },
  });
  const actions = (keep: ForYouHarnessActions['keep'], undo: ForYouHarnessActions['undo'] = vi.fn(() => Promise.resolve())): ForYouHarnessActions => ({
    notNow: vi.fn(() => Promise.resolve()),
    restore: vi.fn(() => Promise.resolve()),
    keep,
    undo,
  });
  const title = enMessages.harnessImprove.kinds.longSession.title;

  it('keeps with Enter by kind and locale once, names the file in a toast, and Undo brings the row back', async () => {
    const keep = vi.fn(() => Promise.resolve(keptRow('k9')));
    const undo = vi.fn(() => Promise.resolve());
    const { update } = renderView(offered([longSession, waitTurns]), { harnessActions: actions(keep, undo) });
    expect(within(stage()).getByTestId('for-you-action')).toHaveTextContent(enMessages.forYou.action.keep);
    expect(within(stage()).getByTestId('for-you-yes')).toHaveTextContent('You can undo it.');
    fireEvent.keyDown(document.body, { key: 'Enter' });
    // A second Enter while the first Keep writes presses nothing.
    fireEvent.keyDown(document.body, { key: 'Enter' });
    await act(() => Promise.resolve());
    expect(keep).toHaveBeenCalledTimes(1);
    expect(keep).toHaveBeenCalledWith('longSession', 'en');
    expect(rowTitles()).toEqual([enMessages.harnessImprove.kinds.waitTurns.title]);
    expect(await screen.findByText(`${title}: kept in atlas-long-session.md.`)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: enMessages.forYou.undo }));
    await act(() => Promise.resolve());
    expect(undo).toHaveBeenCalledWith('k9');
    // Improve's read after the Undo holds the proposal again.
    update(offered([longSession, waitTurns]));
    expect(rowTitles()).toEqual([title, enMessages.harnessImprove.kinds.waitTurns.title]);
  });

  it('leaves the row and says why in one line when the file changed since it was read', async () => {
    const keep = vi.fn(() => Promise.reject('changedSince'));
    renderView(offered([longSession]), { harnessActions: actions(keep) });
    fireEvent.click(within(stage()).getByTestId('for-you-action'));
    await act(() => Promise.resolve());
    expect(keep).toHaveBeenCalledWith('longSession', 'en');
    expect(rowTitles()).toEqual([title]);
    expect(within(stage()).getByTestId('for-you-refused')).toHaveTextContent(
      enMessages.harnessImprove.error.changedSince.replace('{file}', longSession.file),
    );
    expect(screen.queryByRole('button', { name: enMessages.forYou.undo })).toBeNull();
  });

  it('offers Open in Improve and no Keep where Improve would not offer Keep, and Enter opens Improve', () => {
    const keep = vi.fn(() => Promise.resolve(keptRow('k1')));
    const onOpen = vi.fn();
    renderView(offered([longSession], false), { harnessActions: actions(keep), onOpen });
    expect(within(stage()).getByTestId('for-you-action')).toHaveTextContent(enMessages.forYou.action.improve);
    expect(within(stage()).queryByRole('button', { name: new RegExp(`^${enMessages.forYou.action.keep}`) })).toBeNull();
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ kind: 'harness' }));
    expect(keep).not.toHaveBeenCalled();
  });

  describe('one press keeps one proposal', () => {
    let now = NOW;
    beforeEach(() => {
      now = NOW;
      vi.spyOn(Date, 'now').mockImplementation(() => now);
    });
    afterEach(() => vi.restoreAllMocks());
    const keepEach = () => vi.fn((kind: HarnessImproveProposal['kind']) => Promise.resolve({ ...keptRow(`k-${kind}`), kind }));
    const three = () => offered([longSession, waitTurns, overlap]);
    const enter = (init: { repeat?: boolean } = {}) => fireEvent.keyDown(document.body, { key: 'Enter', ...init });
    const enterUp = () => fireEvent.keyUp(document.body, { key: 'Enter' });

    it('keeps once for a held Enter, and the next proposal only on a fresh press', async () => {
      const keep = keepEach();
      renderView(three(), { harnessActions: actions(keep) });
      enter();
      enterUp();
      await act(() => Promise.resolve());
      now += 1_000;
      enter({ repeat: true });
      await act(() => Promise.resolve());
      expect(keep).toHaveBeenCalledTimes(1);
      enter();
      await act(() => Promise.resolve());
      expect(keep.mock.calls.map(([kind]) => kind)).toEqual(['longSession', 'waitTurns']);
    });

    it('keeps once for a second Enter after the first Keep ends, until Enter comes up and the pause passes', async () => {
      const keep = keepEach();
      renderView(three(), { harnessActions: actions(keep) });
      enter();
      await act(() => Promise.resolve());
      now += 1_000;
      enter();
      await act(() => Promise.resolve());
      expect(keep).toHaveBeenCalledTimes(1);
      enterUp();
      now += 100;
      enter();
      await act(() => Promise.resolve());
      expect(keep).toHaveBeenCalledTimes(2);
    });

    it('keeps once for a double click, whose second press lands on the next proposal', async () => {
      const keep = keepEach();
      renderView(three(), { harnessActions: actions(keep) });
      fireEvent.click(within(stage()).getByTestId('for-you-action'), { detail: 1 });
      await act(() => Promise.resolve());
      expect(within(stage()).getByTestId('for-you-action')).toHaveAttribute('data-kind', 'waitTurns');
      fireEvent.click(within(stage()).getByTestId('for-you-action'), { detail: 2 });
      // A single click inside the pause after a Keep keeps nothing either.
      fireEvent.click(within(stage()).getByTestId('for-you-action'), { detail: 1 });
      await act(() => Promise.resolve());
      expect(keep).toHaveBeenCalledTimes(1);
      now += 500;
      fireEvent.click(within(stage()).getByTestId('for-you-action'), { detail: 1 });
      await act(() => Promise.resolve());
      expect(keep.mock.calls.map(([kind]) => kind)).toEqual(['longSession', 'waitTurns']);
    });
  });

  it('sets nothing aside while a Keep writes, by N or by its button', async () => {
    let finish: (row: HarnessImproveKeptRow) => void = () => undefined;
    const keep = vi.fn(() => new Promise<HarnessImproveKeptRow>((resolve) => (finish = resolve)));
    const harnessActions = actions(keep);
    renderView(offered([longSession, waitTurns]), { harnessActions });
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(within(stage()).getByTestId('for-you-not-now')).toBeDisabled();
    fireEvent.keyDown(document.body, { key: 'n', code: 'KeyN' });
    expect(harnessActions.notNow).not.toHaveBeenCalled();
    await act(async () => finish(keptRow('k1')));
  });

  it("says an Undo left the edited note in place, in Improve's words, rather than that it was undone", async () => {
    const undo = vi.fn(() => Promise.reject('noteEdited'));
    renderView(offered([longSession, waitTurns]), { harnessActions: actions(vi.fn(() => Promise.resolve(keptRow('k3'))), undo) });
    fireEvent.keyDown(document.body, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('button', { name: enMessages.forYou.undo }));
    await act(() => Promise.resolve());
    expect(undo).toHaveBeenCalledWith('k3');
    expect(await screen.findByText(enMessages.harnessImprove.error.noteEdited.replace('{note}', 'atlas-long-session.md'))).toBeInTheDocument();
  });

  it('keeps nothing on Enter in a text field or while an input method composes', () => {
    const keep = vi.fn(() => Promise.resolve(keptRow('k1')));
    renderView(offered([longSession]), { harnessActions: actions(keep) });
    const field = document.createElement('input');
    document.body.append(field);
    fireEvent.keyDown(field, { key: 'Enter' });
    field.remove();
    fireEvent.keyDown(document.body, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(document.body, { key: 'Process', code: 'Enter', keyCode: 229 });
    expect(keep).not.toHaveBeenCalled();
  });
});

/** The built-in agent's turn has ended when its card waits, and a card may hold several changes. */
describe('the card of an agent whose turn has ended', () => {
  const cardOf = (card: NonNullable<ForYouAskRow['card']>): ForYouSourceReads => ({
    ...calm,
    asks: [{ kind: 'ask', key: 'built-in:c1:a1', agent: 'Anthropic', action: 'edit', target: card.files.join(', ') || null, command: null, cwd: null, path: null, card, answer: 'there', request: null, since: NOW, door: { to: '/$locale/topology/' } }],
  });

  it.each<[string, NonNullable<ForYouAskRow['card']>, string, string]>([
    ['one file', { changes: 2, files: ['a.md'], isWhole: true }, 'Anthropic wants to change a.md', 'May it change this file?'],
    ['three files', { changes: 2, files: ['a.md', 'b.md', 'c.md'], isWhole: true }, 'Anthropic wants to change 3 files', 'May it change these 3 files?'],
    ['a change that names no file', { changes: 2, files: ['a.md'], isWhole: false }, 'Anthropic wants to make 2 changes', 'May it make these 2 changes?'],
  ])('names or counts everything it holds: %s', (_what, card, row, decide) => {
    renderView(cardOf(card));
    expect(screen.getByTestId('for-you-queue')).toHaveTextContent(row);
    expect(stage()).toHaveTextContent(decide);
    for (const file of card.files) expect(stage()).toHaveTextContent(file);
    expect(within(stage()).queryAllByText('Not every change names its file. The card shows each change.')).toHaveLength(card.isWhole ? 0 : 1);
  });

  it('says what Apply and Cancel do, and promises no further work', () => {
    renderView(cardOf({ changes: 1, files: ['a.md'], isWhole: true }));
    expect(stage()).toHaveTextContent('Apply it');
    expect(stage()).toHaveTextContent('Apply or cancel it on the card in the conversation');
    expect(stage()).not.toHaveTextContent('goes on with its work');
  });
});

it('sends a question asked in the terminal there, and speaks of no card, Allow or Deny', () => {
  renderView({
    ...calm,
    asks: [{ kind: 'ask', key: 'first-question:s', agent: 'Claude Code', action: 'other', target: 'It asks whether you trust this folder.', isInTerminal: true, command: null, cwd: null, path: null, card: null, answer: 'there', request: null, since: NOW, door: { to: '/$locale/topology/' } }],
  });
  expect(stage()).toHaveTextContent('Answer it in the terminal');
  expect(stage()).toHaveTextContent('Opens the terminal that asks');
  expect(stage()).not.toHaveTextContent(/permission card|Allow it|Deny it/);
});

/** A request is answered by one deliberate press, and that press answers only the request it was meant for. */
describe('Allow and Deny on a request', () => {
  let now = NOW;
  beforeEach(() => {
    now = NOW;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    act(() => chatWaits.reset());
  });

  const ask = (key: string, over: Partial<ForYouAskRow> = {}): ForYouAskRow => ({
    kind: 'ask', key, agent: 'Codex', action: 'execute', target: 'pnpm test', command: `pnpm test ${key}`, cwd: '/repo', path: null, card: null, answer: 'here', request: null, since: NOW - 60_000, door: { to: '/$locale/topology/' }, ...over,
  });
  /** Opens each request in the store the page answers through, and lists what reached its conversation. */
  const opened = (...rows: ForYouAskRow[]) => {
    const sent: string[] = [];
    act(() => {
      for (const row of rows) {
        chatWaits.open(row.key, { agent: row.agent, folderName: null, since: row.since });
        chatWaits.answerBy(row.key, (choice) => void sent.push(`${row.key}:${choice}`));
      }
    });
    return sent;
  };
  const asks = (...rows: ForYouAskRow[]): ForYouSourceReads => ({ ...calm, asks: rows });
  const allow = () => within(stage()).getByTestId('for-you-allow');
  const deny = () => within(stage()).getByTestId('for-you-deny');
  const enter = (target: Element = document.body, init: { repeat?: boolean } = {}) => {
    const pressed = fireEvent.keyDown(target, { key: 'Enter', ...init });
    // What a browser does with an Enter on a focused button that nothing prevented.
    if (pressed && target instanceof HTMLButtonElement && target.dataset.requestAnswer) fireEvent.click(target, { detail: 0 });
  };
  const enterUp = () => fireEvent.keyUp(document.activeElement ?? document.body, { key: 'Enter' });

  it('focuses Deny with Enter and answers nothing, then sends the one answer and hands focus to the next row', async () => {
    const rows = [ask('a'), ask('b')];
    const sent = opened(...rows);
    renderView(asks(...rows));
    expect(allow()).toHaveAccessibleDescription('Codex runs this command once and goes on. A command that ran cannot be undone.');
    enter(shownRows()[0]);
    expect(deny()).toHaveFocus();
    // The same Enter, still held, presses nothing.
    enter(deny(), { repeat: true });
    expect(sent).toEqual([]);
    enterUp();
    enter(deny());
    expect(sent).toEqual(['a:reject_once']);
    expect(shownRows()).toHaveLength(1);
    expect(shownRows()[0]).toHaveFocus();
    expect(await screen.findByText(enMessages.agentTalk.permission.answered.reject)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: enMessages.forYou.undo })).toBeNull();
  });

  it('takes the next press after Command+Enter, whose Enter never comes up on a Mac, once Command is let go', () => {
    const rows = [ask('a'), ask('b')];
    for (const press of [() => fireEvent.click(allow(), { detail: 1 }), () => [enter(shownRows()[0]), enterUp(), enter(deny())]]) {
      const sent = opened(...rows);
      const { unmount } = renderView(asks(...rows));
      fireEvent.keyDown(document.body, { key: 'Enter', metaKey: true });
      fireEvent.click(allow(), { detail: 1 });
      now += 500;
      fireEvent.click(allow(), { detail: 1 });
      expect(sent).toHaveLength(1);
      fireEvent.keyUp(document.body, { key: 'Meta' });
      press();
      expect(sent).toHaveLength(2);
      enterUp();
      unmount();
      act(() => chatWaits.reset());
    }
  });

  it('takes no press after Command+Enter while that Enter is still down and repeating', () => {
    const rows = [ask('a'), ask('b')];
    const sent = opened(...rows);
    renderView(asks(...rows));
    fireEvent.keyDown(document.body, { key: 'Enter', metaKey: true });
    fireEvent.click(allow(), { detail: 1 });
    now += 500;
    fireEvent.keyUp(document.body, { key: 'Meta' });
    fireEvent.keyDown(document.body, { key: 'Enter', repeat: true });
    fireEvent.click(allow(), { detail: 1 });
    expect(sent).toEqual(['a:allow_once']);
    enterUp();
    fireEvent.click(allow(), { detail: 1 });
    expect(sent).toEqual(['a:allow_once', 'b:allow_once']);
  });

  it('says where a command runs, or that the agent did not say, beside Allow once', () => {
    const { update } = renderView(asks(ask('a')));
    expect(within(stage()).getByTestId('for-you-artifact')).toHaveTextContent('/repo');
    for (const answer of ['here', 'there'] as const) {
      update(asks(ask('a', { cwd: null, answer })));
      expect(within(stage()).getByTestId('for-you-artifact')).toHaveTextContent(enMessages.forYou.ask.folderUnsaid);
    }
    // Nor does it hide where a command that cannot be read whole runs.
    update(asks(ask('a', { command: null, target: 'Run the build', answer: 'there' })));
    expect(within(stage()).getByTestId('for-you-artifact')).toHaveTextContent('/repo');
    update(asks(ask('a', { command: null, target: 'Run the build', cwd: null, answer: 'there' })));
    expect(within(stage()).getByTestId('for-you-artifact')).toHaveTextContent(enMessages.forYou.ask.folderUnsaid);
    // Not even where it names nothing at all.
    update(asks(ask('a', { command: null, target: null, answer: 'there' })));
    expect(stage()).toHaveTextContent('/repo');
    // A path is its own place.
    update(asks(ask('a', { action: 'read', command: null, cwd: null, path: '/etc/hosts' })));
    expect(within(stage()).getByTestId('for-you-artifact')).toHaveTextContent(/^\/etc\/hosts$/);
  });

  it('answers no second request for a double click, or before the pause ends and Enter comes up', () => {
    const rows = [ask('a'), ask('b')];
    const sent = opened(...rows);
    renderView(asks(...rows));
    fireEvent.click(allow(), { detail: 1 });
    fireEvent.click(allow(), { detail: 2 });
    fireEvent.click(allow(), { detail: 1 });
    expect(sent).toEqual(['a:allow_once']);
    now += 500;
    fireEvent.click(allow(), { detail: 1 });
    expect(sent).toEqual(['a:allow_once', 'b:allow_once']);
  });

  it('answers nothing for a press meant for a request that was just answered elsewhere', () => {
    const rows = [ask('a'), ask('b')];
    const sent = opened(...rows);
    const { update } = renderView(asks(...rows));
    update(asks(rows[1]!));
    fireEvent.click(allow(), { detail: 1 });
    expect(sent).toEqual([]);
    now += 500;
    fireEvent.click(allow(), { detail: 1 });
    expect(sent).toEqual(['b:allow_once']);
  });

  it('offers neither answer for a command Rust did not read whole, and Enter opens its conversation', () => {
    const onOpen = vi.fn();
    const row = ask('a', { answer: 'there' });
    const sent = opened(row);
    renderView(asks(row), { onOpen });
    expect(within(stage()).queryByTestId('for-you-allow')).toBeNull();
    // The same card has both answers for a command read whole, so this one says why it has none.
    expect(within(stage()).getByText(enMessages.forYou.askNotWhole)).toBeInTheDocument();
    expect(within(stage()).getAllByRole('button')).toEqual([within(stage()).getByTestId('for-you-action')]);
    enter();
    expect(onOpen).toHaveBeenCalledWith(row);
    expect(sent).toEqual([]);
  });

  it('keeps an Enter pressed while the command is still being read, and focuses Deny once it is', () => {
    const row = ask('a', { answer: 'reading' });
    const sent = opened(row);
    const { update } = renderView(asks(row));
    fireEvent.click(allow(), { detail: 1 });
    expect(sent).toEqual([]);
    enter();
    expect(deny()).not.toHaveFocus();
    update(asks(ask('a')));
    expect(deny()).toHaveFocus();
    fireEvent.keyDown(deny(), { key: 'Escape' });
    expect(shownRows()[0]).toHaveFocus();
  });

  it('leaves the row and both answers when the answer did not go, and says so', () => {
    const row = ask('a');
    opened(row);
    chatWaits.answerBy('a', () => {
      throw new Error('closed');
    });
    renderView(asks(row));
    fireEvent.click(deny(), { detail: 1 });
    expect(within(stage()).getByRole('alert')).toHaveTextContent(enMessages.agentTalk.permission.answered.failed);
    expect(allow()).toBeEnabled();
    expect(shownRows()).toHaveLength(1);
  });
});

/** The open item stays the person's: only they move off it while it waits. */
describe('A row that arrives while an item is open', () => {
  let now = NOW;
  beforeEach(() => {
    now = NOW;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    act(() => chatWaits.reset());
  });
  const asked: ForYouQuestionRow = { ...question, document: cacheDocument };
  const request: ForYouAskRow = { ...waiting.asks[0]!, key: 'w:1', answer: 'here' };
  const typing = () => answersOf({ folder: 'working', draftOf: () => 'half' });
  const reads = (next: Partial<ForYouSourceReads> = {}): ForYouSourceReads => ({ ...calm, vault: { status: 'ready', rows: [asked] }, ...next });
  const opened = () => {
    const sent: string[] = [];
    act(() => {
      chatWaits.open('w:1', { agent: 'Codex', folderName: null, since: NOW });
      chatWaits.answerBy('w:1', (choice) => void sent.push(choice));
    });
    return sent;
  };

  it.each([
    ['a request', { asks: [request] }],
    ['a waiting session', { sessions: waiting.sessions }],
  ] as const)('leaves the first question open under the cursor when %s arrives above it', (_what, arrived) => {
    const onOpen = vi.fn();
    const { update } = renderView(reads(), { answers: typing(), onOpen });
    const sent = opened();
    const field = screen.getByTestId('answer-field');
    act(() => field.focus());
    update(reads(arrived), typing());
    expect(within(stage()).getByTestId('for-you-quote')).toHaveTextContent(asked.statement);
    expect(within(stage()).getByTestId('answer-field')).toBe(field);
    expect(field).toHaveFocus();
    expect(field.closest('[inert]')).toBeNull();
    for (const key of ['Enter', ' ', 'j']) fireEvent.keyDown(document.activeElement!, { key, code: key === 'j' ? 'KeyJ' : key });
    expect(field).toHaveFocus();
    expect(shownRows()[1]).toHaveAttribute('aria-current', 'true');
    expect(sent).toEqual([]);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('opens with the cursor in the answer for a person who pressed Answer, and on nothing of its own otherwise', () => {
    const opening = { key: forYouRowKey(asked), index: 0 };
    const { unmount } = renderView(reads(), { answers: typing(), initialKey: { ...opening, toAnswer: true } });
    expect(screen.getByTestId('answer-field')).toHaveFocus();
    unmount();
    renderView(reads(), { answers: typing(), initialKey: opening });
    expect(screen.getByTestId('answer-field')).not.toHaveFocus();
  });

  it('keeps the open question in the queue when new ones push it past the first few', () => {
    const more = Array.from({ length: QUESTIONS_FIRST }, (_, at): ForYouQuestionRow => ({ ...asked, slug: `capabilities/a-${at}`, statement: `Is ${at} new?` }));
    const { update } = renderView(reads(), { answers: typing() });
    update(reads({ vault: { status: 'ready', rows: [...more, asked] } }), typing());
    expect(within(stage()).getByTestId('for-you-quote')).toHaveTextContent(asked.statement);
    expect(shownRows().at(-1)).toHaveAttribute('aria-current', 'true');
  });

  it('answers nothing for a press already on its way when a request comes up on the calm page', () => {
    const { update } = renderView(calm);
    const sent = opened();
    update({ ...calm, asks: [request] });
    fireEvent.click(within(stage()).getByTestId('for-you-allow'), { detail: 1 });
    expect(sent).toEqual([]);
    now += 401;
    fireEvent.click(within(stage()).getByTestId('for-you-allow'), { detail: 1 });
    expect(sent).toEqual(['allow_once']);
  });
});

describe('Answering a question', () => {
  // A failed case must not leave its clock to the next one.
  afterEach(() => vi.restoreAllMocks());

  const typed = 'Yes, one cache for all.';
  const asked = { ...question, document: cacheDocument };
  const other = { ...question, slug: 'capabilities/queue', statement: 'Is the queue ordered?', document: { ...cacheDocument, slug: 'capabilities/queue' } };
  const reads = (...rows: ForYouQuestionRow[]): ForYouSourceReads => ({ ...calm, vault: { status: 'ready', rows } });
  const turnOn = (next: Partial<AnswerTurn>): AnswerTurn => ({
    key: 'k', rootPath: '/v', slug: asked.slug, statement: asked.statement, subject: 'question', keepKey: 'dock', sessionId: 's-1', typed, agent: 'Claude Code', from: 'forYou', phase: 'settled', startedAt: NOW - 12_000,
    endedAt: null, waitKey: null, undoable: true, steps: [], outcome: null, passage: null, said: null, undo: 'none', undoFiles: [], ...next,
  });
  const withTurn = (next: Partial<AnswerTurn>, more: Partial<ForYouAnswers> = {}) => {
    const turn = turnOn(next);
    return answersOf({ turnOf: (row) => (row.statement === asked.statement ? turn : null), ...more });
  };
  const field = () => within(stage()).getByTestId<HTMLTextAreaElement>('answer-field');
  const row = () => shownRows()[0]!;
  const enter = (target: Element, more: KeyboardEventInit = {}) => fireEvent.keyDown(target, { key: 'Enter', code: 'Enter', ...more });

  it('puts the cursor in the field with Enter, never by selecting the row, and gives it back with Esc', () => {
    const onDraft = vi.fn();
    renderView(reads(asked), { answers: answersOf({ draftOf: () => typed, onDraft }) });
    fireEvent.click(row());
    expect(field()).not.toHaveFocus();
    act(() => row().focus());
    enter(row());
    expect(field()).toHaveFocus();
    expect(field().selectionStart).toBe(typed.length);
    fireEvent.change(field(), { target: { value: `${typed} Mostly.` } });
    expect(onDraft).toHaveBeenCalledWith(expect.objectContaining({ statement: asked.statement }), `${typed} Mostly.`);
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(row()).toHaveFocus();
    expect(field()).toHaveValue(typed);
  });

  it('sends with Command+Enter alone: never by Enter twice, held, in the queue or while composing', () => {
    const platform = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    onTestFinished(() => platform.mockRestore());
    const onSend = vi.fn();
    renderView(reads(asked), { answers: answersOf({ draftOf: () => typed, onSend }) });
    act(() => row().focus());
    enter(row());
    enter(row(), { repeat: true });
    enter(field(), { repeat: true });
    enter(field());
    enter(field());
    enter(field(), { metaKey: true, isComposing: true });
    enter(field(), { metaKey: true, repeat: true });
    enter(row(), { metaKey: true });
    enter(document.body, { metaKey: true });
    fireEvent.keyDown(row(), { key: 'n', code: 'KeyN' });
    expect(onSend).not.toHaveBeenCalled();
    enter(field(), { metaKey: true });
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledWith(expect.objectContaining({ slug: asked.slug, statement: asked.statement }));
  });

  it('types J, K and N in the field instead of moving', () => {
    renderView(reads(asked, other), { answers: answersOf({ draftOf: () => typed }) });
    act(() => field().focus());
    for (const key of ['j', 'k', 'n']) fireEvent.keyDown(field(), { key, code: `Key${key.toUpperCase()}` });
    expect(row()).toHaveAttribute('aria-current', 'true');
    expect(field()).toHaveFocus();
  });

  it('sends nothing while an agent works or waits here, and says what to do instead', () => {
    const onSend = vi.fn();
    for (const [folder, says] of [['working', enMessages.forYou.blocked.working], ['stopped', enMessages.forYou.blocked.stopped]] as const) {
      renderView(reads(asked), { answers: answersOf({ folder, draftOf: () => typed, onSend }) });
      expect(within(stage()).getByTestId('for-you-record')).toBeDisabled();
      expect(within(stage()).getByTestId('for-you-record')).toHaveAccessibleDescription(says);
      expect(field()).not.toHaveAttribute('readonly');
      enter(field(), { metaKey: true });
      cleanup();
    }
    const onConnect = vi.fn();
    const onOpenDocument = vi.fn();
    renderView(reads(asked), { answers: answersOf({ agent: null, draftOf: () => typed, onSend, onConnect, onOpenDocument }) });
    expect(within(stage()).queryByTestId('for-you-record')).toBeNull();
    enter(field(), { metaKey: true });
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.click(within(stage()).getByTestId('for-you-connect'));
    expect(onConnect).toHaveBeenCalledTimes(1);
    fireEvent.click(within(stage()).getByTestId('for-you-answer-in-document'));
    expect(onOpenDocument, 'without an agent a person still answers in the file').toHaveBeenCalledTimes(1);
  });

  it('sends nothing that would end a command of another conversation, names it and its screen, and offers its Stop', () => {
    const onSend = vi.fn();
    for (const [left, says] of [
      [{ work: 'running', commands: ['pnpm dev'], screen: 'map' }, /^A command that the conversation on Map started is still running\. .*pnpm dev$/],
      [{ work: 'perhaps', commands: [], screen: null }, /^Atlas cannot tell whether a command that another conversation started is still running\. /],
    ] as const) {
      const stop = vi.fn();
      renderView(reads(asked), { answers: answersOf({ leftCommand: { ...left, stop }, draftOf: () => typed, onSend }) });
      const send = within(stage()).getByTestId('for-you-record');
      expect(send).toBeDisabled();
      expect(send).toHaveAccessibleDescription(says);
      expect(field()).not.toHaveAttribute('readonly');
      enter(field(), { metaKey: true });
      fireEvent.click(within(stage()).getByRole('button', { name: 'Stop' }));
      expect(stop).toHaveBeenCalledOnce();
      cleanup();
    }
    expect(onSend).not.toHaveBeenCalled();
  });

  it('says what recording does, and which line goes, before anything is sent', () => {
    renderView(reads(asked), { answers: answersOf({ draftOf: () => typed }) });
    expect(field()).toHaveAccessibleDescription(`Claude Code writes it into the document and removes the question on line ${asked.line}. You can undo it. Your answer and the files the agent reads go to its provider.`);
  });

  it('opens the document of a question it could not read, instead of answering it', () => {
    const onOpenDocument = vi.fn();
    renderView(reads(question), { answers: answersOf({ onOpenDocument }) });
    act(() => row().focus());
    enter(row());
    expect(onOpenDocument).toHaveBeenCalledTimes(1);
    expect(within(stage()).queryByTestId('answer-field')).toBeNull();
  });

  it('gives the keys back to the queue when the answer goes, and counts the question no more', () => {
    const { update } = renderView(reads(asked), { answers: answersOf({ draftOf: () => typed }) });
    act(() => field().focus());
    update(reads(asked), withTurn({ phase: 'connecting' }, { draftOf: () => typed }));
    expect(row()).toHaveFocus();
    expect(field()).toHaveAttribute('readonly');
    expect(field()).toHaveValue(typed);
    expect(within(row()).getByTestId('for-you-mark')).toHaveTextContent(enMessages.forYou.mark.writing);
    expect(screen.getByTestId('for-you-head')).toHaveTextContent(enMessages.forYou.head.none);
    // The row is still there, so the calm page waits.
    expect(screen.getByTestId('for-you')).toHaveAttribute('data-for-you-state', 'rows');
    expect(within(screen.getByTestId('for-you-group-questions')).getByRole('heading', { level: 2 })).toHaveTextContent(new RegExp(`^${enMessages.forYou.groupAnswered}$`));
    // Enter on a sent answer types nothing and opens nothing.
    enter(row());
    expect(row()).toHaveFocus();
  });

  it('shows the step at hand, and stops through the turn itself', () => {
    const steps = Array.from({ length: 6 }, (_, at) => ({ id: `${at}`, label: { kind: 'kind' as const, text: 'read' }, file: `src/deep/file-${at}.ts`, at: at * 1_000, endedAt: at === 5 ? null : at * 1_000 + 2_000 }));
    const onStop = vi.fn();
    renderView(reads(asked), { answers: withTurn({ phase: 'writing', steps }, { onStop }) });
    const shown = within(stage()).getAllByTestId('for-you-step');
    expect(shown.map((step) => step.textContent)).toEqual(['Read file-5.ts']);
    fireEvent.click(within(stage()).getByTestId('for-you-stop'));
    expect(onStop).toHaveBeenCalledWith(expect.objectContaining({ key: 'k' }));
  });

  it('selects the request the answer waits on', () => {
    const request = { ...waiting.asks[0]!, key: 'w:1', answer: 'here' as const };
    renderView({ ...reads(asked), asks: [request] }, { answers: withTurn({ phase: 'asking', waitKey: 'w:1' }) });
    fireEvent.click(shownRows()[1]!);
    expect(within(stage()).getByTestId('for-you-turn')).toHaveTextContent('Claude Code needs your permission');
    fireEvent.click(within(stage()).getByTestId('for-you-see-request'));
    expect(shownRows()[0]).toHaveAttribute('aria-current', 'true');
    expect(shownRows()[0]).toHaveFocus();
    expect(within(stage()).getByTestId('for-you-allow')).not.toHaveFocus();
  });

  it('sets the written passage over the words as typed, and goes on only when asked', () => {
    const passage = { line: 5, text: 'One cache serves every reader.', marks: [], stamp: "(a person's answer, 1970-01-31)", under: null };
    const written = { ...asked, asSent: asked, left: true, document: { ...cacheDocument, definition: `${cacheDocument.definition} ${passage.text} ${passage.stamp}` } };
    const onUndo = vi.fn();
    const answers = withTurn({ outcome: 'written', passage: { ...passage, text: `${cacheDocument.definition} ${passage.text}` }, undo: 'ready' }, { onUndo });
    renderView(reads(written, other), { answers });
    expect(within(stage()).getByTestId('for-you-turn')).toHaveTextContent(enMessages.forYou.turn.written);
    expect(within(stage()).getByTestId('for-you-passage')).toHaveTextContent(new RegExp(`${passage.text}$`));
    expect(within(stage()).getByTestId('for-you-own')).toHaveTextContent(typed);
    expect(within(stage()).queryByTestId('answer-field')).toBeNull();
    expect(row()).toHaveAttribute('aria-current', 'true');
    expect(screen.getByTestId('for-you-head')).toHaveTextContent('1 question waiting');
    fireEvent.click(within(stage()).getByTestId('for-you-undo'));
    expect(onUndo).toHaveBeenCalledTimes(1);
    fireEvent.click(within(stage()).getByTestId('for-you-next'));
    expect(shownRows()[1]).toHaveFocus();
    expect(within(stage()).getByTestId('for-you-quote')).toHaveTextContent(other.statement);
  });

  it('counts going to the next item, by its button or its key, as done with this one; no other way off it', () => {
    const onMoveOn = vi.fn();
    renderView(reads({ ...asked, asSent: asked, left: true }, other), { answers: withTurn({ outcome: 'written' }, { onMoveOn }) });
    fireEvent.click(shownRows()[1]!);
    fireEvent.keyDown(document.body, { key: 'k', code: 'KeyK' });
    expect(row()).toHaveAttribute('aria-current', 'true');
    expect(onMoveOn).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'j', code: 'KeyJ' });
    expect(onMoveOn).toHaveBeenCalledTimes(1);
    fireEvent.click(row());
    fireEvent.click(within(stage()).getByTestId('for-you-next'));
    expect(onMoveOn.mock.calls.map(([moved]) => (moved as { statement: string }).statement)).toEqual([asked.statement, asked.statement]);
  });

  it('names the list a line went into beside the result, in the words over that list, and nothing where it is unknown', () => {
    const passage = { line: 12, text: 'A judge of its own.', marks: [], stamp: "(a person's answer, 1970-01-31)", under: null };
    const { document: heading, turn: says } = enMessages.forYou;
    const holding = (next: Partial<RowDocument>) => ({ ...asked, asSent: asked, left: true, document: { ...cacheDocument, ...next } });
    const line = `${passage.text} ${passage.stamp}`;
    for (const [next, caption] of [
      [{ includes: [line] }, `Written under “${heading.includes}”`],
      [{ excludes: ['Eviction', line] }, `Written under “${heading.excludes}”`],
      [{ unverified: [{ line: 12, statement: line }] }, `Written under “${says.unverifiedList}”`],
      [{ definition: line }, says.written],
    ] as const) {
      renderView(reads(holding(next as Partial<RowDocument>)), { answers: withTurn({ outcome: 'written', passage }) });
      expect(within(stage()).getByTestId('for-you-turn')).toHaveTextContent(new RegExp(`^${caption}$`));
      cleanup();
    }
    renderView(reads(holding({ excludes: [line] })), { answers: withTurn({ outcome: 'partly', passage }) });
    expect(within(stage()).getByTestId('for-you-agent')).toHaveTextContent(line);
  });

  it('draws no link to a conversation that cannot be opened, in any state', () => {
    for (const next of [{ phase: 'writing' }, { phase: 'asking' }, { outcome: 'written' }, { outcome: 'partly' }, { outcome: 'unchanged' }, { phase: 'undone' }] as const) {
      for (const door of [null, vi.fn()]) {
        renderView(reads(asked), { answers: withTurn(next, { conversationDoorOf: () => door }) });
        const link = within(stage()).queryByTestId('for-you-see-conversation');
        expect(link !== null).toBe(door !== null);
        if (link) fireEvent.click(link);
        if (door) expect(door).toHaveBeenCalledTimes(1);
        cleanup();
      }
    }
  });

  it('offers Undo in words only where there is one, until Next item or, on the last row, Done', () => {
    const { leaves, undoHere, undoUntilDone } = enMessages.forYou.turn;
    const written = { ...asked, asSent: asked, left: true };
    for (const [rows, undo, says] of [
      [[written, other], 'ready', `${leaves} ${undoHere}`], [[written], 'ready', `${leaves} ${undoUntilDone}`], [[written, other], 'none', leaves], [[written], 'none', leaves],
    ] as const) {
      renderView(reads(...rows), { answers: withTurn({ outcome: 'written', undo }) });
      expect(within(stage()).getByText(leaves, { exact: false })).toHaveTextContent(new RegExp(`^${says}$`));
      cleanup();
    }
  });

  it('ends a written result at once, though the page has only now read that its question is gone', () => {
    const onDone = vi.fn();
    const answers = withTurn({ outcome: 'written' }, { onDone });
    const written: ForYouQuestionRow = { ...asked, asSent: asked, left: true };
    for (const gone of ['empty', 'words'] as const) {
      const { update } = renderView(reads(written), { answers });
      update(reads({ ...written, gone }), answers);
      fireEvent.click(within(stage()).getByTestId('for-you-done'));
      cleanup();
    }
    expect(onDone).toHaveBeenCalledTimes(2);
  });

  it('ends the last row with Done or J, and opens the row above it', () => {
    const last = { ...asked, asSent: asked, left: true };
    // The queue stands in the documents' order.
    const above = { ...other, slug: 'capabilities/audit' };
    for (const press of [
      () => fireEvent.click(within(stage()).getByTestId('for-you-done')),
      () => fireEvent.keyDown(document.body, { key: 'j', code: 'KeyJ' }),
      () => fireEvent.keyDown(document.body, { key: 'ㅓ', code: 'KeyJ' }),
    ]) {
      const onDone = vi.fn();
      renderView(reads(above, last), { answers: withTurn({ outcome: 'written' }, { onDone }) });
      expect(within(stage()).queryByTestId('for-you-done')).toBeNull();
      fireEvent.click(shownRows()[1]!);
      expect(within(stage()).queryByTestId('for-you-next')).toBeNull();
      press();
      expect(onDone).toHaveBeenCalledTimes(1);
      expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ slug: asked.slug }));
      expect(shownRows()[0]).toHaveFocus();
      expect(shownRows()[0]).toHaveAttribute('aria-current', 'true');
      cleanup();
    }
  });

  it('clears one result for a double click or a second J, and the next once the press is a new one', () => {
    let now = NOW;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const rows = ['capabilities/audit', asked.slug].map((slug): ForYouQuestionRow => ({ ...asked, slug, asSent: { ...asked, slug }, left: true }));
    for (const press of [
      () => fireEvent.click(within(stage()).getByTestId('for-you-done')),
      () => fireEvent.keyDown(document.body, { key: 'j', code: 'KeyJ' }),
    ]) {
      let held = rows;
      const onDone = vi.fn((done: ForYouQuestionRow) => {
        held = held.filter((row) => row.slug !== done.slug);
      });
      const answers = withTurn({ outcome: 'written', undo: 'ready' }, { onDone });
      const { update } = renderView(reads(...held), { answers });
      fireEvent.click(shownRows()[1]!);
      press();
      update(reads(...held), answers);
      press();
      expect(onDone.mock.calls.map(([done]) => done.slug)).toEqual([asked.slug]);
      now += 401;
      press();
      expect(onDone).toHaveBeenCalledTimes(2);
      cleanup();
      now += 401;
    }
  });

  it('clears nothing on the last row for an arrow or a held key, or while a turn or its undo runs', () => {
    const last = { ...asked, asSent: asked, left: true };
    const j = (more = {}) => fireEvent.keyDown(document.body, { key: 'j', code: 'KeyJ', ...more });
    for (const [next, press, button] of [
      [{ outcome: 'written' }, () => fireEvent.keyDown(document.body, { key: 'ArrowDown', code: 'ArrowDown' }), true],
      [{ outcome: 'written' }, () => j({ repeat: true }), true],
      [{ outcome: 'written', undo: 'running' }, j, true],
      [{ phase: 'writing' }, j, false],
      [{ phase: 'reading' }, j, false],
    ] as const) {
      const onDone = vi.fn();
      renderView(reads(last), { answers: withTurn(next, { onDone }) });
      press();
      expect(onDone).not.toHaveBeenCalled();
      expect(within(stage()).queryByTestId('for-you-done') !== null).toBe(button);
      cleanup();
    }
  });

  it('offers Done for an answer kept under a new question, whose old one no document asks', () => {
    for (const [left, offered] of [[true, true], [false, false]] as const) {
      const onDone = vi.fn();
      renderView(reads(left ? { ...asked, asSent: asked, left } : asked), { answers: withTurn({ outcome: 'keptOpen' }, { onDone }) });
      expect(within(stage()).queryByTestId('for-you-done') !== null).toBe(offered);
      fireEvent.keyDown(document.body, { key: 'j', code: 'KeyJ' });
      expect(onDone).toHaveBeenCalledTimes(offered ? 1 : 0);
      cleanup();
    }
  });

  it('fades a finished result out as it stood, not as a question again', () => {
    const last = { ...asked, asSent: asked, left: true };
    const { update } = renderView(reads(last), { answers: withTurn({ outcome: 'written' }) });
    update(reads(), answersOf());
    const leaving = screen.getByTestId('for-you-detail-leaving');
    expect(within(leaving).getByTestId('for-you-own')).toHaveTextContent(typed);
    expect(within(leaving).getByTestId('for-you-done')).toBeInTheDocument();
    expect(within(leaving).queryByTestId('answer-field')).toBeNull();
  });

  it('keeps a contradicted question waiting, its answer under it and the agent quoted', () => {
    const passage = { line: 4, text: 'One cache.', marks: [], stamp: "(a person's answer, 1970-01-31)", under: asked.statement };
    renderView(reads(asked), { answers: withTurn({ outcome: 'keptOpen', passage, said: 'The code holds two caches.', undo: 'ready' }) });
    expect(screen.getByTestId('for-you-head')).toHaveTextContent('1 question waiting');
    expect(within(row()).getByTestId('for-you-mark')).toHaveTextContent(enMessages.forYou.mark.keptOpen);
    expect(within(stage()).getByTestId('for-you-said')).toHaveTextContent('“The code holds two caches.”');
    expect(within(stage()).getByTestId('for-you-typed')).toHaveTextContent(typed);
    expect(field()).toHaveValue('');
    expect(field()).toHaveAttribute('placeholder', enMessages.forYou.answer.again);
  });

  it('never says written for what the document does not hold, and gives the words back where they can go again', () => {
    for (const [outcome, says, again] of [
      ['notWritten', 'Your answer was not written.', true],
      ['unchanged', 'Claude Code did not finish.', true],
      ['lost', 'Atlas could not find your answer', false],
      ['partly', 'The document was partly changed.', false],
      [null, 'Atlas could not read the document', false],
    ] as const) {
      renderView(reads(asked), { answers: withTurn({ outcome }, { draftOf: () => (again ? typed : '') }) });
      expect(within(stage()).getByTestId('for-you-turn')).toHaveTextContent(says);
      expect(stage()).not.toHaveTextContent(enMessages.forYou.turn.written);
      if (again) expect(field()).toHaveValue(typed);
      else expect(within(stage()).getByTestId('for-you-open-document')).toBeInTheDocument();
      cleanup();
    }
  });

  it('files a partly changed document by whether it still asks: waiting on one side, to check on the other', () => {
    const heading = () => within(screen.getByTestId('for-you-group-questions')).getByRole('heading', { level: 2 });
    const answers = withTurn({ outcome: 'partly', undo: 'ready' });
    const { update } = renderView(reads(asked), { answers });
    expect(heading()).toHaveTextContent(/^Questions to answer1$/);
    expect(screen.getByTestId('for-you-head')).toHaveTextContent('1 question waiting');
    update(reads({ ...asked, asSent: asked, left: true }), answers);
    expect(heading()).toHaveTextContent(/^Questions to check$/);
    expect(screen.getByTestId('for-you-head')).toHaveTextContent(enMessages.forYou.head.none);
  });

  it('says why an answer did not go, whatever the reason, and lets it go again', () => {
    const { unread, working, stopped, noAgent } = enMessages.forYou.blocked;
    for (const [refused, says] of [
      ['unread', unread], ['working', working], ['stopped', stopped], ['noAgent', noAgent],
      ['running', /^A command that another conversation started is still running\./],
      ['perhaps', /^Atlas cannot tell whether a command that another conversation started is still running\./],
    ] as const) {
      const onSend = vi.fn();
      renderView(reads(asked), { answers: answersOf({ draftOf: () => typed, refusedOf: () => refused, onSend }) });
      const send = within(stage()).getByTestId('for-you-record');
      expect(send).toHaveAccessibleDescription(says);
      expect(field()).toHaveValue(typed);
      fireEvent.click(send);
      expect(onSend).toHaveBeenCalledTimes(1);
      cleanup();
    }
  });

  it('never discards with a press meant for Record, as the question goes under it', () => {
    let now = NOW;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const onDiscard = vi.fn();
    const answers = answersOf({ draftOf: () => typed, onDiscard });
    const { update } = renderView(reads(asked), { answers });
    const record = within(stage()).getByTestId('for-you-record');
    act(() => record.focus());
    update(reads({ ...asked, line: null, left: true, gone: 'words' }), answers);
    const discard = within(stage()).getByTestId('for-you-discard');
    expect(discard).not.toBe(record);
    expect(discard).not.toHaveFocus();
    fireEvent.click(discard, { detail: 1 });
    expect(onDiscard).not.toHaveBeenCalled();
    now += 500;
    fireEvent.click(discard, { detail: 1 });
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });

  it('keeps words typed for a question that is gone where they were typed, to finish, move or discard and never to send', () => {
    let now = NOW;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const onDraft = vi.fn();
    const onDiscard = vi.fn();
    const onSend = vi.fn();
    const answers = answersOf({ draftOf: (of) => (of.statement === asked.statement ? typed : ''), onDraft, onDiscard, onSend });
    const { update } = renderView(reads(asked), { answers });
    act(() => field().focus());
    const reworded = { ...asked, statement: 'Is one cache shared by all?' };
    for (const document of [cacheDocument, null]) {
      update(reads(reworded, { ...asked, line: null, document, left: true, gone: 'words' }), answers);
      expect(within(stage()).getByTestId('for-you-quote')).toHaveTextContent(asked.statement);
      expect(field()).toHaveValue(typed);
      expect(field()).toHaveFocus();
      // A sentence under way is not cut off: it goes on to the question it is moved to.
      expect(field()).not.toHaveAttribute('readonly');
      expect(field()).toHaveAccessibleDescription(`${document === null ? enMessages.forYou.answer.questionClosed
        : enMessages.forYou.answer.questionChanged} Your answer stays until you move or discard it.`);
      expect(within(stage()).queryByTestId('for-you-record')).toBeNull();
      enter(field(), { metaKey: true });
    }
    expect(onSend).not.toHaveBeenCalled();
    now += 500;
    act(() => shownRows()[1]!.focus());
    enter(shownRows()[1]!);
    expect(field()).toHaveFocus();
    fireEvent.click(within(stage()).getByTestId('for-you-discard'), { detail: 2 });
    expect(onDiscard).not.toHaveBeenCalled();
    fireEvent.click(within(stage()).getByTestId('for-you-discard'), { detail: 1 });
    expect(onDiscard).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ statement: asked.statement }));
    update(reads(reworded), answersOf());
    expect(shownRows()[0]).toHaveFocus();
  });

  it('offers no send for a question gone after its answer was undone or came to nothing, and lets both go with the words', () => {
    const left: ForYouQuestionRow = { ...asked, asSent: asked, left: true, gone: 'words' };
    for (const [turn, letsGo] of [[{ phase: 'undone', undo: 'none' }, true], [{ outcome: 'notWritten', undo: 'none' }, false]] as const) {
      const onDiscard = vi.fn();
      const onDone = vi.fn();
      renderView(reads(left), { answers: withTurn(turn, { draftOf: () => typed, onDiscard, onDone }) });
      expect(within(stage()).queryByTestId('for-you-record')).toBeNull();
      expect(field()).toHaveValue(typed);
      // What became of the answer stays beside the words.
      expect(within(stage()).getByTestId('for-you-agent')).toBeVisible();
      fireEvent.click(within(stage()).getByTestId('for-you-discard'), { detail: 1 });
      expect(onDiscard).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ statement: asked.statement }));
      expect(onDone).toHaveBeenCalledTimes(letsGo ? 1 : 0);
      cleanup();
    }
  });

  it('moves words typed for a gone question to one its document asks now, and goes on there', () => {
    const goneRow: ForYouQuestionRow = { ...asked, line: null, document: cacheDocument, left: true, gone: 'words' };
    const now = (statement: string, next: Partial<ForYouQuestionRow> = {}): ForYouQuestionRow => ({ ...asked, document: cacheDocument, statement, ...next });
    const reworded = now('Is one cache shared by all?');
    const begun = now('Who clears it?');
    const elsewhere = now('Which currency?', { slug: 'capabilities/billing' });
    let drafts: Record<string, string> = { [asked.statement]: typed, [begun.statement]: 'The nightly job.' };
    const onMove = vi.fn((from: ForYouQuestionRow, to: ForYouQuestionRow) => {
      drafts = { ...drafts, [from.statement]: '', [to.statement]: drafts[from.statement]! };
    });
    const answers = answersOf({ draftOf: (of) => drafts[of.statement] ?? '', onMove });
    let clock = NOW;
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    const { update } = renderView(reads(asked), { answers });
    update(reads(reworded, begun, elsewhere, goneRow), answers);
    expect(within(stage()).getByTestId('for-you-quote')).toHaveTextContent(asked.statement);
    // One with words of its own, or of another document, is no place for these.
    const moves = within(stage()).getAllByTestId('for-you-move');
    expect(moves).toHaveLength(1);
    expect(moves[0]).toHaveAccessibleDescription(reworded.statement);
    clock += 500;
    fireEvent.click(moves[0]!);
    expect(onMove).toHaveBeenCalledExactlyOnceWith(goneRow, reworded);
    update(reads(reworded, begun, elsewhere), answers);
    expect(within(stage()).getByTestId('for-you-quote')).toHaveTextContent(reworded.statement);
    expect(field()).toHaveValue(typed);
    expect(field()).toHaveFocus();
    expect((field() as HTMLTextAreaElement).selectionStart).toBe(typed.length);
  });

  it('names no question to move to where the document asks none that is free', () => {
    const { update } = renderView(reads({ ...asked, line: null, document: cacheDocument, left: true, gone: 'words' }), { answers: answersOf({ draftOf: () => typed }) });
    expect(within(stage()).queryByTestId('for-you-moves')).toBeNull();
    expect(field()).toHaveAccessibleDescription('This question was changed or removed in the document. Your answer stays until you discard it.');
    update(reads(asked));
    expect(within(stage()).queryByTestId('for-you-moves')).toBeNull();
  });

  it('gives discarded words back with Undo', async () => {
    const goneRow: ForYouQuestionRow = { ...asked, line: null, document: cacheDocument, left: true, gone: 'words' };
    const onRestore = vi.fn();
    renderView(reads(goneRow), { answers: answersOf({ draftOf: () => typed, onRestore }) });
    fireEvent.click(within(stage()).getByTestId('for-you-discard'), { detail: 1 });
    expect(await screen.findByText(enMessages.forYou.answer.discarded)).toBeVisible();
    fireEvent.click(await screen.findByRole('button', { name: enMessages.forYou.undo }));
    expect(onRestore).toHaveBeenCalledExactlyOnceWith(goneRow, typed);
  });

  it('lets a question that is gone, its answer undone and no words left, go with Done', () => {
    const onDone = vi.fn();
    renderView(reads({ ...asked, asSent: asked, left: true, gone: 'empty' }), { answers: withTurn({ phase: 'undone', undo: 'none' }, { onDone }) });
    expect(within(stage()).getByTestId('for-you-person')).toHaveTextContent(enMessages.forYou.answer.questionChanged);
    fireEvent.click(within(stage()).getByTestId('for-you-done'));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('keeps the words of a question whose document was set aside, and says why they cannot go', () => {
    renderView(reads({ ...asked, line: null, document: cacheDocument, left: true, gone: 'words', setAside: true }), { answers: answersOf({ draftOf: () => typed }) });
    expect(field()).toHaveValue(typed);
    expect(field()).toHaveAccessibleDescription(`${enMessages.forYou.answer.questionSetAside} Your answer stays until you discard it.`);
    expect(within(stage()).queryByTestId('for-you-record')).toBeNull();
  });

  it('goes on taking words where the cursor stands, though the question left before any was typed', () => {
    const onDraft = vi.fn();
    const onEnterField = vi.fn();
    const answers = answersOf({ onDraft, onEnterField });
    const { update } = renderView(reads(asked), { answers });
    act(() => field().focus());
    expect(onEnterField).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ statement: asked.statement }));
    const reworded = { ...asked, document: cacheDocument, statement: 'Is one cache shared by all?' };
    update(reads(reworded, { ...asked, line: null, document: cacheDocument, left: true, gone: 'empty' }), answers);
    expect(field()).toHaveFocus();
    expect(field()).not.toHaveAttribute('readonly');
    expect(within(stage()).queryByTestId('for-you-discard')).toBeNull();
    expect(within(stage()).getByTestId('for-you-move')).toHaveTextContent(enMessages.forYou.answer.answerThis);
    fireEvent.change(field(), { target: { value: 'Yes' } });
    expect(onDraft).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ statement: asked.statement, gone: 'empty' }), 'Yes');
  });

  it('keeps the field under the cursor when its document grows or goes', () => {
    const answers = answersOf();
    const { update } = renderView(reads(asked), { answers });
    const typedIn = field();
    act(() => typedIn.focus());
    for (const now of [{ ...asked, document: { ...cacheDocument, includes: Array.from({ length: 60 }, (_, at) => `Read ${at}`) } }, { ...asked, line: null, document: null, left: true, gone: 'words' as const }]) {
      update(reads(now), answers);
      expect(field()).toBe(typedIn);
      expect(typedIn).toHaveFocus();
    }
  });

  it('lets an empty question that is gone, the only row there is, go with Done', () => {
    const onDone = vi.fn();
    const row: ForYouQuestionRow = { ...asked, line: null, document: cacheDocument, left: true, gone: 'empty' };
    renderView(reads(row), { answers: answersOf({ onDone }) });
    fireEvent.click(within(stage()).getByTestId('for-you-done'));
    expect(onDone).toHaveBeenCalledExactlyOnceWith(row);
  });

  it('opens the answer with Enter after a click that left the focus on the page, as WebKit does', () => {
    renderView(reads(asked), { answers: answersOf() });
    const main = screen.getByTestId('for-you');
    act(() => main.focus());
    enter(main);
    expect(field()).toHaveFocus();
  });

  it('never folds a question that holds typed words behind the button for more', () => {
    const many = Array.from({ length: QUESTIONS_FIRST + 4 }, (_, at): ForYouQuestionRow => ({ ...asked, slug: `capabilities/a-${at}`, statement: `Is ${at} new?` }));
    const drafted = many[QUESTIONS_FIRST + 1]!;
    renderView(reads(...many), { answers: answersOf({ draftOf: (of) => (of.statement === drafted.statement ? typed : '') }) });
    expect(rowTitles()).toHaveLength(QUESTIONS_FIRST + 2);
    expect(rowTitles().at(-1)).toContain(drafted.statement);
  });

  it('holds Undo while an agent works or waits in the folder, and says what it waits for', () => {
    const onUndo = vi.fn();
    const undoOf = () => within(stage()).getByTestId('for-you-undo');
    const over = (folder: ForYouAnswers['folder'], undo: AnswerTurn['undo'] = 'ready') => withTurn({ outcome: 'written', undo }, { folder, onUndo });
    const { update } = renderView(reads(asked), { answers: over('working') });
    for (const folder of ['working', 'stopped'] as const) {
      update(reads(asked), over(folder));
      expect(undoOf()).toBeDisabled();
      expect(undoOf()).toHaveAccessibleDescription(enMessages.forYou.turn.undoWaits[folder]);
    }
    // A command of another conversation ends with nothing an undo does.
    update(reads(asked), withTurn({ outcome: 'written', undo: 'ready' }, { leftCommand: { work: 'running', commands: [], screen: 'map', stop: vi.fn() }, onUndo }));
    expect(undoOf()).toBeEnabled();
    // A turn that began under the press: the store took nothing back.
    update(reads(asked), over('free', { failed: 'turn-running', some: false }));
    expect(within(stage()).getByTestId('for-you-undo-refused')).toHaveTextContent(`Undo stopped: ${enMessages.agentUndo.reason.turnRunning}.`);
    fireEvent.click(undoOf());
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('offers no agent to connect while it still looks for one', () => {
    renderView(reads(asked), { answers: answersOf({ agent: null, checking: true, draftOf: () => typed }) });
    expect(within(stage()).queryByTestId('for-you-connect')).toBeNull();
    expect(within(stage()).getByTestId('for-you-record')).toBeDisabled();
  });

  it('names the other files an undo puts back before it is pressed, two and then a count', () => {
    const files = (...paths: string[]) => withTurn({ outcome: 'written', undo: 'ready', undoFiles: ['capabilities/cache.md', ...paths] });
    renderView(reads(asked), { answers: files() });
    expect(within(stage()).queryByTestId('for-you-undo-also')).toBeNull();
    cleanup();
    for (const [paths, says] of [
      [['a.md'], 'Undo also puts back a.md.'],
      [['a.md', 'b.md'], 'Undo also puts back a.md and b.md.'],
      [['a.md', 'b.md', 'c.md', 'd.md'], 'Undo also puts back a.md, b.md and 2 more.'],
    ] as const) {
      renderView(reads(asked), { answers: files(...paths) });
      expect(within(stage()).getByTestId('for-you-undo-also')).toHaveTextContent(says);
      expect(within(stage()).getByTestId('for-you-undo')).toHaveAccessibleDescription(says);
      cleanup();
    }
  });

  it('names the file that held an undo back, says when part went back, and keeps Undo to press again', () => {
    const { turn } = enMessages.forYou;
    for (const [undo, says] of [
      [{ refused: 'edited', file: 'capabilities/queue.md', some: false }, 'Not undone: capabilities/queue.md.'],
      [{ refused: 'edited', file: 'capabilities/queue.md', some: true }, `${turn.undoPartly} Not undone: capabilities/queue.md.`],
      [{ refused: 'edited', file: null, some: false }, turn.undoFailed],
      [{ failed: 'write-failed', some: true }, `${turn.undoPartly} ${turn.undoFailed}`],
    ] as const) {
      const onUndo = vi.fn();
      renderView(reads(asked), { answers: withTurn({ outcome: 'written', undo }, { onUndo }) });
      expect(within(stage()).getByTestId('for-you-undo-refused')).toHaveTextContent(new RegExp(`^${says.replaceAll('.', '\\.')}`));
      fireEvent.click(within(stage()).getByTestId('for-you-undo'));
      expect(onUndo).toHaveBeenCalledTimes(1);
      cleanup();
    }
  });
});

describe('a change without an ending', () => {
  const removal = { id: 'o1', n: 0, act: 'work_status_cleanup', atMs: NOW - 3 * 3_600_000, on: 'feat/x', isOfANewerAtlas: false, inOpenFolder: false, inCodeFolder: true } satisfies CutOffAct as CutOffAct;
  const cutOff = (...rows: CutOffAct[]): ForYouSourceReads => ({ ...calm, cutOff: { status: 'ready', rows, project: { openFolder: null, codeFolder: null } } });
  const words = enMessages.forYou.cutOff;

  it('says which, about what, when and where to look, and claims nothing of how it ended', () => {
    const [onOpen, onDismiss] = [vi.fn(), vi.fn()];
    renderView(cutOff(removal), { onOpen, onDismiss });
    expect(screen.getByTestId('for-you-head')).toHaveTextContent('1 change to check waiting · the oldest from 3 hours ago');
    expect(within(stage()).getByTestId('for-you-ask')).toHaveTextContent('Atlas closed before it recorded how removing feat/x ended');
    expect(within(stage()).getByTestId('for-you-fact-when')).toBeInTheDocument();
    expect(within(stage()).getByText(words.act.work_status_cleanup.look)).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
    expect(onOpen).toHaveBeenCalledOnce();
    fireEvent.click(within(stage()).getByTestId('for-you-dismiss'));
    fireEvent.keyDown(window, { key: 'n', code: 'KeyN' });
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });

  it('names the server by its port and leads to where it is listed', () => {
    const onOpen = vi.fn();
    renderView(cutOff({ ...removal, act: 'server_stop', on: ':5173' }), { onOpen });
    expect(within(stage()).getByTestId('for-you-ask')).toHaveTextContent('Atlas closed before it recorded how stopping the server on :5173 ended');
    expect(within(stage()).getByText(words.act.server_stop.look)).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it('tells of a clear of build output, whose line names nothing, in words of its own', () => {
    const onOpen = vi.fn();
    renderView(cutOff({ ...removal, act: 'build_output_clear', on: null }), { onOpen });
    expect(within(stage()).getByTestId('for-you-ask')).toHaveTextContent(words.act.build_output_clear.title);
    expect(within(stage()).getByText(words.act.build_output_clear.look)).toBeInTheDocument();
    expect(within(stage()).queryByTestId('for-you-fact-act')).toBeNull();
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it.each([
    ['an act this Atlas does not know', { ...removal, act: 'retired_act' }, words.title, words.look],
    ['an act that named nothing', { ...removal, on: null }, words.title, words.look],
    ['a line of a newer Atlas', { ...removal, isOfANewerAtlas: true }, words.newer.title, words.newer.look],
  ])('tells %s in general words and leads nowhere', (_what, row, title, look) => {
    const onDismiss = vi.fn();
    renderView(cutOff(row), { onDismiss });
    expect(within(stage()).getByTestId('for-you-ask')).toHaveTextContent(title);
    expect(within(stage()).getByText(look)).toBeInTheDocument();
    expect(within(stage()).getByTestId('for-you-fact-act')).toHaveTextContent(row.act);
    expect(within(stage()).queryByTestId('for-you-action')).toBeNull();
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it.each([
    ['another folder', { ...removal, inCodeFolder: false, inOpenFolder: true }, words.elsewhere],
    ['another folder, for a fix', { ...removal, act: 'fix_worktree_delete', inCodeFolder: true }, words.elsewhere],
    ['a folder its line does not say', { ...removal, inCodeFolder: null, inOpenFolder: null }, words.unknown],
    ['another folder, for an act this Atlas does not know', { ...removal, act: 'retired_act', inCodeFolder: false }, words.elsewhere],
  ])('says so of a change in %s, and leads nowhere', (_where, row, look) => {
    renderView(cutOff(row));
    expect(within(stage()).getByText(look)).toBeInTheDocument();
    expect(within(stage()).queryByTestId('for-you-action')).toBeNull();
    expect(screen.getByTestId('for-you-head')).toHaveTextContent('1 change to check');
  });

  it.each([
    ['work_status_cleanup', { view: 'worktrees' }],
    ['work_status_cleanup_put_back', { view: 'worktrees' }],
    ['server_stop', { view: 'resources' }],
    ['build_output_clear', { view: 'resources' }],
    ['build_output_rule_set', { view: 'resources' }],
    ['fix_worktree_delete', { lens: 'workarounds' }],
  ])('leads a cut-off %s to the tab that shows it', (act, search) => {
    expect(cutOffAddress({ kind: 'cutOff', cutOff: { ...removal, act, inOpenFolder: true } })).toMatchObject({ search });
  });

  it.each(['ticket_write', 'ticket_settle', 'ticket_remove', 'tickets_rule_add'])('leads a cut-off %s to Tickets', (act) => {
    expect(cutOffAddress({ kind: 'cutOff', cutOff: { ...removal, act, inCodeFolder: true } })).toMatchObject({ to: '/$locale/tickets/' });
  });

  it.each(['en', 'ko', 'ja', 'zh'])('names the buttons as they read there (%s)', async (locale) => {
    const catalogue = async (name: string) => (await import(`../../../../messages/${locale}/${name}.json`)).default;
    const { act } = (await catalogue('forYou')).cutOff;
    const { result } = (await catalogue('topology')).workarounds;
    expect(act.work_status_cleanup.look).toContain((await catalogue('workStatus')).cleanup.button);
    for (const button of [result.discard, result.removeWorktree, result.deleteRest]) expect(act.fix_worktree_delete.look).toContain(button);
  });

  it.each([
    ['ticket_write', '/code/shop'],
    ['ticket_settle', '/code/shop'],
    ['ticket_remove', 'T-12'],
    ['tickets_rule_add', '/code/shop'],
  ])('says in its own words what became of a cut-off %s', (act, on) => {
    renderView(cutOff({ ...removal, act, on }));
    const own = words.act[act as 'ticket_write'];
    expect(within(stage()).getByTestId('for-you-ask')).toHaveTextContent(own.title.replace('{on}', on));
    expect(within(stage()).getByText(own.look)).toBeInTheDocument();
  });

  it('does not say that nothing waits while its log could not be read', () => {
    renderView({ ...calm, cutOff: { status: 'failed' } });
    expect(screen.getByText(words.notRead)).toBeInTheDocument();
    expect(screen.getByTestId('for-you-head')).toHaveTextContent(enMessages.forYou.head.unread);
  });
});
