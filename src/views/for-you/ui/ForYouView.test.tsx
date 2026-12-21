import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { toast } from 'sonner';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { HarnessImproveKeptRow, HarnessImproveProposal } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { ToastProvider } from '@/shared/ui';
import { waitFor } from '@/tests/helpers/wait-for';

import enMessages from '../../../../messages/en.json';
import type { ForYouRow } from '../model/for-you-row';
import type { ForYouHarnessActions, ForYouSourceReads } from '../model/use-for-you-sources';
import { QUESTIONS_FIRST } from './ForYouQueue';
import { ForYouView } from './ForYouView';
import { GROUP_PAGE } from './ForYouQueue';

vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

afterEach(async () => {
  // Sonner unmounts a dismissed toast 200 ms after marking it removed; that must happen while the DOM still exists.
  await waitFor(() => expect(document.querySelector('[data-sonner-toast][data-removed="true"]')).toBeNull());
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
  it('heads the queue with what waits by kind: stopped agents, then questions, then proposals', () => {
    renderView(waiting);
    // With agents stopped, the head names them first and leaves the decisions' age out.
    expect(screen.getByTestId('for-you-head')).toHaveTextContent('2 agents are stopped · 1 question, 1 document to decide and 1 memory proposal also waiting');
    expect(within(screen.getByTestId('for-you-group-stopped')).getByRole('heading', { level: 2 })).toHaveTextContent(`${enMessages.forYou.groupStopped}2${enMessages.forYou.groupAgeStopped}`);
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

  it('names three proposals by their own kind, each with its own fact, and says their shared age once', () => {
    renderView({ ...calm, harness: { status: 'ready', rows: [longSession, waitTurns, overlap] } });
    expect(rowTitles()).toEqual([
      enMessages.harnessImprove.kinds.longSession.title,
      enMessages.harnessImprove.kinds.waitTurns.title,
      enMessages.harnessImprove.kinds.overlap.title,
    ]);
    const subs = shownRows().map((row) => row.querySelector('[data-row-title]')?.nextElementSibling?.textContent);
    expect(subs).toEqual(['4 of 12 sessions grew too long', 'Waited by checking 38 times', 'Up to 4 heavy commands ran at once']);
    // One check found all three, so the group line carries the age and the rows carry none.
    expect(screen.queryAllByTestId('for-you-age')).toEqual([]);
    expect(screen.getByTestId('for-you-group-age')).toHaveTextContent('All from the check 7 days ago');
    expect(within(screen.getByTestId('for-you-group-harness')).getByRole('heading', { level: 2 })).toHaveTextContent(`${enMessages.forYou.groupHarness}3`);
    expect(screen.getByTestId('for-you-head')).toHaveTextContent('3 memory proposals waiting · the oldest from 7 days ago');
  });

  it('gives each proposal its own age when they came from checks on different days', () => {
    renderView({ ...calm, harness: { status: 'ready', rows: [longSession, { ...waitTurns, triggerAtMs: NOW - 2 * DAY }] } });
    expect(screen.queryByTestId('for-you-group-age')).toBeNull();
    expect(screen.getAllByTestId('for-you-age').map((age) => age.textContent)).toEqual(['7 days', '2 days']);
  });

  it("puts a proposal's ask, its note as a new file, what keeping it does and its finding in a sentence on the stage", () => {
    const memoryPath = '/Users/me/.claude/projects/repo/memory';
    renderView({ ...calm, harness: { status: 'ready', rows: [longSession] }, ledger: { kept: [], dismissed: [], checkedAtMs: null, memoryPath, keepOffered: false } });
    expect(within(stage()).getByTestId('for-you-ask')).toHaveTextContent(`${enMessages.harnessImprove.kinds.longSession.title}: add this note to Claude Code's memory?`);
    expect(within(stage()).getByTestId('for-you-rule')).toHaveTextContent(enMessages.harnessImprove.rules.newSession.body);
    expect(within(stage()).getByTestId('for-you-new-file')).toHaveAttribute('title', memoryPath);
    expect(within(stage()).getByTestId('for-you-yes')).toHaveTextContent(enMessages.forYou.consequence.keep.then);
    expect(within(stage()).getByTestId('for-you-action')).toHaveTextContent(enMessages.forYou.action.improve);
    expect(within(stage()).getByTestId('for-you-no')).toHaveTextContent('1.5 times');
    // Sizes wait in the folded evidence; the line says the finding with the kind's own condition.
    expect(within(stage()).queryByTestId('for-you-bytes')).toBeNull();
    // Four of twelve long sessions as a tally, captioned with Improve's own condition for a long session.
    const evidence = within(stage()).getByTestId('for-you-evidence');
    expect(evidence.querySelector('[data-session-tally]')).toHaveAttribute('data-session-tally', '4/12');
    expect(evidence).toHaveTextContent(`${enMessages.forYou.tally.longSession} 4${enMessages.forYou.tally.rest} 8`);
    expect(evidence).toHaveTextContent(enMessages.harnessImprove.kinds.longSession.trigger);
    // The fold says it opens.
    expect(within(stage()).getByTestId('for-you-why-mark')).toBeInTheDocument();
    fireEvent.click(within(stage()).getByTestId('for-you-why-toggle'));
    expect(within(stage()).getByTestId('for-you-why')).toHaveTextContent('the largest grew to 310K tokens of context over 21 messages.');
    expect(within(stage()).getByTestId('for-you-bytes')).toHaveTextContent('Each session start reads 132 bytes more with this note');
    expect(within(stage()).getByTestId('for-you-evidence-sessions')).toHaveTextContent('3f2a9c01');
  });

  it('says a finding too large for a tally in a sentence that quotes its condition', () => {
    renderView({ ...calm, harness: { status: 'ready', rows: [{ ...longSession, problem: { ...longSession.problem, count: 4, total: 25 } }] } });
    const evidence = within(stage()).getByTestId('for-you-evidence');
    expect(evidence.querySelector('[data-session-tally]')).toBeNull();
    expect(evidence).toHaveTextContent(`4 of 25 sessions grew long · ${enMessages.forYou.tally.longSession}: ${enMessages.harnessImprove.kinds.longSession.trigger}`);
  });

  it('sets a proposal aside with N, selects the next row, and brings it back with Undo', async () => {
    const notNow = vi.fn(() => Promise.resolve());
    const restore = vi.fn(() => Promise.resolve());
    const { update } = renderView({ ...calm, harness: { status: 'ready', rows: [longSession, waitTurns] } }, { harnessActions: { notNow, restore, keep: vi.fn(), undo: vi.fn() } });
    // Not now wears the same quiet plane as a question's map link.
    expect(within(stage()).getByTestId('for-you-not-now').className).toContain('bg-[color:var(--color-overlay-2)]');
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
    expect(within(stage()).getByTestId('for-you-artifact')).toHaveTextContent('$pnpm checks:changed');
    expect(within(stage()).getByTestId('for-you-why')).toHaveTextContent(`${enMessages.forYou.why.request}“Tidy the docs”`);
    expect(within(stage()).getByTestId('for-you-action')).toHaveTextContent(enMessages.forYou.action.conversation);
    // The age is in whole minutes, and the outcomes carry no button of their own.
    expect(within(stage()).getByTestId('for-you-stop-clock')).toHaveTextContent(/^Stopped [\d,]+ (minute|hour|day)s?$/);
    expect(within(within(stage()).getByTestId('for-you-yes')).queryByRole('button')).toBeNull();

    fireEvent.keyDown(document.body, { key: 'j', code: 'KeyJ' });
    // A session's stage says what the list holds and what each answer does; what Atlas does not read sits in the evidence line.
    expect(within(stage()).getByTestId('for-you-artifact')).toHaveTextContent(`feat-aClaude Code${enMessages.forYou.session.state.answer}`);
    expect(within(stage()).getByTestId('for-you-stop-clock')).toHaveTextContent(/^Stopped over /);
    expect(within(stage()).getByTestId('for-you-yes')).toHaveTextContent(enMessages.forYou.consequence.workshop.then);
    expect(within(stage()).getByTestId('for-you-no')).toHaveTextContent(enMessages.forYou.consequence.wait.then);
    expect(within(stage()).getByTestId('for-you-why')).toHaveTextContent(enMessages.forYou.session.unread);
    fireEvent.keyDown(document.body, { key: 'j', code: 'KeyJ' });
    expect(within(stage()).getByTestId('for-you-evidence')).toHaveTextContent('“Who owns refunds?”“Which currency?”');
    fireEvent.keyDown(document.body, { key: 'j', code: 'KeyJ' });
    expect(within(stage()).getByTestId('for-you-quote')).toHaveTextContent('Is the cache shared?');
    expect(within(stage()).getByTestId('for-you-why')).toHaveTextContent(`${enMessages.forYou.why.concept}Cache · Storage`);
    expect(within(stage()).getByTestId('for-you-line')).toHaveTextContent('Line 3');
    expect(within(stage()).getByTestId('for-you-action')).toHaveTextContent('Answer in Review');
    expect(within(stage()).getByTestId('for-you-map')).toHaveAttribute('href', '/topology/?p=capabilities%2Fcache');
    expect(within(stage()).getByTestId('for-you-map').className).toContain('bg-[color:var(--color-overlay-2)]');
    // Nothing to unfold under a question's document line, so no toggle.
    expect(within(stage()).queryByTestId('for-you-why-toggle')).toBeNull();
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

  it('draws three questions, then forty more at a press', () => {
    const questions = Array.from({ length: GROUP_PAGE + 5 }, (_, line) => ({ kind: 'question' as const, slug: 'capabilities/cache', line, statement: `Question ${line}?`, name: null, domain: null }));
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
    keepId: 'k1', atMs: NOW - 9 * DAY, kind: 'waitTurns', file: 'atlas-wait.md', before: 6.3, after: 1.8, watching: null,
    verdict: { kind: 'helped', low: 4, high: 8, sessions: 15 }, edited: false, bytesAdded: 120, ...overrides,
  });

  it('says so, then what still works, what was read and the last check, each in a sentence', () => {
    renderView({ ...calm, working: ['main-4'], documents: 214, ledger: { kept: [], dismissed: [], checkedAtMs: NOW - 30 * 60_000, memoryPath: null, keepOffered: true } });
    expect(screen.getByTestId('for-you')).toHaveAttribute('data-for-you-state', 'calm');
    expect(screen.getByTestId('for-you-calm')).toHaveTextContent(enMessages.forYou.calm);
    expect(screen.getByTestId('for-you-head')).toHaveTextContent(enMessages.forYou.head.none);
    expect(screen.getByTestId('for-you-calm-working')).toHaveTextContent('1 Claude Code session is working, and none is stoppedmain-4');
    expect(screen.getByTestId('for-you-calm-working').querySelector('[data-state-dot]')).toHaveAttribute('data-state-dot', 'live');
    expect(screen.getByTestId('for-you-calm-questions')).toHaveTextContent("This folder's 214 documents hold 0 open questions");
    expect(screen.getByTestId('for-you-calm-checked')).toHaveTextContent('Claude Code sessions were last checked today at 11:30');
    // The figure in each sentence is the one word set stronger.
    expect(screen.getByTestId('for-you-calm-checked').querySelector('b')).toHaveTextContent('today at 11:30');
    expect(screen.getByTestId('for-you-privacy')).toHaveTextContent(enMessages.forYou.privacy);
    expect(screen.queryByTestId('for-you-recent')).toBeNull();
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
    expect(within(judged!).getByTestId('for-you-recent-outcome')).toHaveTextContent('It helpedCheck-only turns fell from 6.3 to 1.8 per session');
    expect(within(judged!).getByTestId('for-you-recent-outcome')).toHaveAttribute('data-verdict-ink', 'good');
    expect(within(watched!).getByTestId('for-you-recent-outcome')).toHaveTextContent('WatchingJudged after 9 more sessions');
    expect(within(putOff!).getByTestId('for-you-recent-outcome')).toHaveTextContent('Put offShown again if it grows');
    expect(within(putOff!).getByTestId('for-you-recent-outcome')).toHaveAttribute('data-verdict-ink', 'receded');
    // The sentence carries the change; no range figure is drawn beside it.
    expect(screen.getByTestId('for-you-recent').querySelector('[data-range-verdict]')).toBeNull();
  });
});

describe("Keep from Your turn: Improve's own Keep, pressed on the stage", () => {
  const keptRow = (keepId: string): HarnessImproveKeptRow => ({
    keepId, atMs: NOW, kind: 'longSession', file: 'atlas-long-session.md', before: null, after: null, watching: 0, verdict: null, edited: false, bytesAdded: 132,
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
    expect(within(stage()).getByTestId('for-you-yes')).toHaveTextContent('You can undo it here or in Improve.');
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
