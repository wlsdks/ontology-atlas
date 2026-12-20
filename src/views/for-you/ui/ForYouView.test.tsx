import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { toast } from 'sonner';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { HarnessImproveKeptRow, HarnessImproveProposal } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { ToastProvider } from '@/shared/ui';

import enMessages from '../../../../messages/en.json';
import type { ForYouRow } from '../model/for-you-row';
import type { ForYouHarnessActions, ForYouSourceReads } from '../model/use-for-you-sources';
import { ForYouView, GROUP_PAGE } from './ForYouView';

vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

afterEach(() => {
  cleanup();
  toast.dismiss();
});

const DAY = 86_400_000;
const NOW = 30 * DAY + 12 * 3_600_000;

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
  working: null,
  ledger: null,
  documents: null,
};

const question = { kind: 'question' as const, slug: 'capabilities/cache', line: 3, statement: 'Is the cache shared?', name: 'Cache', domain: 'Storage' };

const waiting: ForYouSourceReads = {
  ...calm,
  asks: [{ kind: 'ask', key: 's:1', agent: 'Claude', action: 'execute', target: 'pnpm checks:changed', request: 'Tidy the docs', since: NOW - 3_600_000, door: { to: '/$locale/topology/' } }],
  sessions: { status: 'ready', rows: [{ kind: 'session', worktreeId: 'w', worktree: 'feat-a', state: 'answer', firstSeenMs: NOW - 60_000 }] },
  vault: {
    status: 'ready',
    rows: [question, { kind: 'kept', slug: 'capabilities/billing', note: null, questions: ['Who owns refunds?', 'Which currency?'], name: 'Billing', domain: null }],
  },
  harness: { status: 'ready', rows: [longSession] },
};

function renderView(reads: ForYouSourceReads, options: { onOpen?: (row: ForYouRow) => void; harnessActions?: ForYouHarnessActions } = {}) {
  const view = (next: ForYouSourceReads) => (
    <IntlProvider locale="en" messages={enMessages} timeZone="UTC">
      <ToastProvider>
        <ForYouView state="ready" reads={next} nowMs={NOW} onOpen={options.onOpen ?? (() => undefined)} harnessActions={options.harnessActions} />
      </ToastProvider>
    </IntlProvider>
  );
  const rendered = render(view(reads));
  return { ...rendered, update: (next: ForYouSourceReads) => rendered.rerender(view(next)) };
}

const shownRows = () => screen.getAllByTestId('for-you-row').filter((row) => row.closest('[data-row-phase="leave"]') === null);
const rowTitles = () => shownRows().map((row) => row.querySelector('[data-row-title]')?.textContent);
const stage = () => screen.getByTestId('for-you-detail');

describe('For you', () => {
  it('heads the queue with the count and the oldest wait: stopped agents, then questions, then proposals', () => {
    renderView(waiting);
    expect(screen.getByTestId('for-you-head')).toHaveTextContent('5 waiting · the oldest for 7 days');
    expect(within(screen.getByTestId('for-you-group-stopped')).getByRole('heading', { level: 2 })).toHaveTextContent(`${enMessages.forYou.groupStopped}2`);
    expect(rowTitles()).toEqual([
      'Claude wants to run a command',
      'Claude Code waits for your answer in feat-a',
      'Billing is kept for your decision',
      'Is the cache shared?',
      enMessages.harnessImprove.kinds.longSession.title,
    ]);
    // A stopped agent is the strongest whatever its age; a week-old proposal leads its own group.
    expect(shownRows().map((row) => row.dataset.waitWeight ?? null)).toEqual(['stopped', 'stopped', null, null, 'week']);
    expect(screen.getAllByTestId('for-you-age').map((age) => age.querySelector('[data-age-tone]')?.getAttribute('data-age-tone'))).toEqual(['watch', 'watch', 'quiet']);
    expect(within(stage()).getByTestId('for-you-stop-clock').querySelector('[data-age-tone]')).toHaveAttribute('data-age-tone', 'watch');
    expect(shownRows()[0]).toHaveAttribute('aria-current', 'true');
  });

  it('names three proposals by their own kind, each with its own facts and age', () => {
    renderView({ ...calm, harness: { status: 'ready', rows: [longSession, waitTurns, overlap] } });
    expect(rowTitles()).toEqual([
      enMessages.harnessImprove.kinds.longSession.title,
      enMessages.harnessImprove.kinds.waitTurns.title,
      enMessages.harnessImprove.kinds.overlap.title,
    ]);
    const subs = shownRows().map((row) => row.querySelector('[data-row-title]')?.nextElementSibling?.textContent);
    expect(subs).toEqual(['4 of 12 sessions · largest context 310K tokens', '38 turns only waiting or checking · 6 sessions', '9 sessions · up to 4 at once']);
    expect(new Set(subs).size).toBe(3);
    expect(screen.getAllByTestId('for-you-age').map((age) => age.textContent)).toEqual(['7 days', '7 days', '7 days']);
    expect(within(screen.getByTestId('for-you-group-harness')).getByRole('heading', { level: 2 })).toHaveTextContent(`${enMessages.forYou.groupHarness}3`);
  });

  it("puts a proposal's ask, its note at full size, what it adds each session and its finding in numbers on the stage", () => {
    renderView({ ...calm, harness: { status: 'ready', rows: [longSession] }, ledger: { kept: [], dismissed: [], checkedAtMs: null, loadedBytes: 29_100 } });
    expect(within(stage()).getByTestId('for-you-ask')).toHaveTextContent(`${enMessages.harnessImprove.kinds.longSession.title}: add this note to Claude Code's memory?`);
    expect(within(stage()).getByTestId('for-you-rule')).toHaveTextContent(enMessages.harnessImprove.rules.newSession.body);
    expect(within(stage()).getByTestId('for-you-bytes')).toHaveTextContent('+132 bytes each session');
    expect(within(stage()).getByTestId('for-you-yes')).toHaveTextContent('each session start reads 132 bytes more');
    // What session start reads now and after a Keep, from Improve's own figures.
    expect(within(stage()).getByTestId('for-you-load')).toHaveTextContent('Read at session start29.1 kB → 29.2 kB');
    // The sessions it showed in as pips against all twelve, then its share of the week.
    const evidence = within(stage()).getByTestId('for-you-evidence');
    expect(evidence.querySelector('[data-pips]')).toHaveAttribute('data-pips', '4+0/12');
    expect(evidence).toHaveTextContent('4/12 sessions');
    expect(evidence).toHaveTextContent('6% of the last 7 days’ context');
    fireEvent.click(within(stage()).getByTestId('for-you-why-toggle'));
    expect(within(stage()).getByTestId('for-you-why')).toHaveTextContent('the largest grew to 310K tokens of context over 21 messages.');
    expect(within(stage()).getByTestId('for-you-evidence-sessions')).toHaveTextContent('3f2a9c01');
  });

  it('sets a proposal aside with N, selects the next row, and brings it back with Undo', async () => {
    const notNow = vi.fn(() => Promise.resolve());
    const restore = vi.fn(() => Promise.resolve());
    const { update } = renderView({ ...calm, harness: { status: 'ready', rows: [longSession, waitTurns] } }, { harnessActions: { notNow, restore } });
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
    renderView({ ...calm, harness: { status: 'ready', rows: [longSession] } }, { harnessActions: { notNow, restore: vi.fn() } });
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
    renderView({ ...calm, vault: { status: 'ready', rows: [question] }, harness: { status: 'ready', rows: [longSession] } }, { harnessActions: { notNow: onQuestion, restore: vi.fn() } });
    fireEvent.keyDown(document.body, { key: 'n', code: 'KeyN' });
    expect(onQuestion).not.toHaveBeenCalled();
  });

  it('walks rows with J and K, shows each kind its own stage, and opens the row with Enter', () => {
    const onOpen = vi.fn();
    renderView(waiting, { onOpen });
    expect(within(stage()).getByTestId('for-you-ask')).toHaveTextContent('May it run this command?');
    expect(within(stage()).getByTestId('for-you-artifact')).toHaveTextContent('$pnpm checks:changed');
    expect(within(stage()).getByTestId('for-you-evidence')).toHaveTextContent('“Tidy the docs”');
    expect(within(stage()).getByTestId('for-you-action')).toHaveTextContent(enMessages.forYou.action.conversation);

    fireEvent.keyDown(document.body, { key: 'j', code: 'KeyJ' });
    expect(within(stage()).getByTestId('for-you-advice')).toHaveTextContent(enMessages.forYou.session.unread);
    fireEvent.keyDown(document.body, { key: 'j', code: 'KeyJ' });
    expect(within(stage()).getByTestId('for-you-evidence')).toHaveTextContent('“Who owns refunds?”“Which currency?”');
    fireEvent.keyDown(document.body, { key: 'j', code: 'KeyJ' });
    expect(within(stage()).getByTestId('for-you-quote')).toHaveTextContent('Is the cache shared?');
    expect(within(stage()).getByTestId('for-you-why')).toHaveTextContent(`Cache · Storage · ${enMessages.forYou.question.noAdvice}`);
    expect(within(stage()).getByTestId('for-you-map')).toHaveAttribute('href', '/topology/?p=capabilities%2Fcache');
    fireEvent.keyDown(document.body, { key: 'k', code: 'KeyK' });
    fireEvent.keyDown(document.body, { key: 'j', code: 'KeyJ' });

    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ kind: 'question', slug: 'capabilities/cache' }));
  });

  it('draws no stopped group with sessions only working, and says how many work at the top of the queue', () => {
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

  it('moves the selection to the next row when the selected one is settled', () => {
    const { update } = renderView(waiting);
    update({ ...waiting, asks: [] });
    expect(shownRows()[0]).toHaveTextContent('Claude Code waits for your answer in feat-a');
    expect(shownRows()[0]).toHaveAttribute('aria-current', 'true');
  });

  it('draws forty rows a group and forty more at a press', () => {
    const questions = Array.from({ length: GROUP_PAGE + 3 }, (_, line) => ({ kind: 'question' as const, slug: 'capabilities/cache', line, statement: `Question ${line}?`, name: null, domain: null }));
    renderView({ ...calm, vault: { status: 'ready', rows: questions } });
    expect(screen.getAllByTestId('for-you-row')).toHaveLength(GROUP_PAGE);
    fireEvent.click(screen.getByTestId('for-you-more-questions'));
    expect(screen.getAllByTestId('for-you-row')).toHaveLength(GROUP_PAGE + 3);
  });
});

describe('For you with nothing waiting', () => {
  const kept = (overrides: Partial<HarnessImproveKeptRow>): HarnessImproveKeptRow => ({
    keepId: 'k1', atMs: NOW - 9 * DAY, kind: 'waitTurns', file: 'atlas-wait.md', before: 6.3, after: 1.8, watching: null,
    verdict: { kind: 'helped', low: 4, high: 8, sessions: 15 }, edited: false, bytesAdded: 120, ...overrides,
  });

  it('says so in one sentence, with what still works, what was read and the last check', () => {
    renderView({ ...calm, working: ['main-4'], documents: 214, ledger: { kept: [], dismissed: [], checkedAtMs: NOW - 30 * 60_000, loadedBytes: 0 } });
    expect(screen.getByTestId('for-you')).toHaveAttribute('data-for-you-state', 'calm');
    expect(screen.getByTestId('for-you-calm')).toHaveTextContent(enMessages.forYou.calm);
    expect(screen.getByTestId('for-you-calm-working')).toHaveTextContent('1Claude Code sessions workingmain-4');
    expect(screen.getByTestId('for-you-calm-working').querySelector('[data-state-dot]')).toHaveAttribute('data-state-dot', 'live');
    expect(screen.getByTestId('for-you-calm-questions')).toHaveTextContent('0 open questionsin 214 documents');
    expect(screen.getByTestId('for-you-calm-checked')).toHaveTextContent('Today 11:30');
    expect(screen.getByTestId('for-you-privacy')).toHaveTextContent(enMessages.forYou.privacy);
    expect(screen.queryByTestId('for-you-head')).toBeNull();
    expect(screen.queryByTestId('for-you-recent')).toBeNull();
  });

  it('shows a judged change before and after with its verdict, and a watched one only by the sessions left', () => {
    renderView({ ...calm, ledger: { kept: [kept({}), kept({ keepId: 'k2', atMs: NOW - DAY, kind: 'overlap', after: null, verdict: null, watching: 6 })], dismissed: [], checkedAtMs: null, loadedBytes: 0 } });
    const [watched, judged] = screen.getAllByTestId('for-you-recent-row');
    expect(judged).toHaveTextContent(enMessages.harnessImprove.kinds.waitTurns.title);
    expect(within(judged!).getByTestId('for-you-recent-outcome')).toHaveTextContent(`6.3 → 1.8${enMessages.harnessImprove.verdict.helped}`);
    expect(within(watched!).getByTestId('for-you-recent-outcome')).toHaveTextContent('9 more sessions to judge');
    expect(within(watched!).getByTestId('for-you-recent-outcome')).not.toHaveTextContent('→');
    // The judged change sits on its usual range, its after dot in the verdict's ink; a watched one draws none.
    expect(judged!.querySelector('[data-range-verdict]')).toHaveAttribute('data-range-verdict', 'helped');
    expect(watched!.querySelector('[data-range-verdict]')).toBeNull();
  });
});
