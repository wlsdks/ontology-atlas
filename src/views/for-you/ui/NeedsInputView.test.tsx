import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { HarnessImproveProposal } from '@/shared/lib/harness-improve/tauri-harness-improve';

import enMessages from '../../../../messages/en.json';
import type { ForYouRow } from '../model/for-you-row';
import type { ForYouSourceReads } from '../model/use-for-you-sources';
import { GROUP_PAGE, NeedsInputView } from './NeedsInputView';

vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

afterEach(cleanup);

const NOW = 10 * 3_600_000;
const proposal = { kind: 'longSession', triggerAtMs: NOW - 2 * 3_600_000 } as HarnessImproveProposal;

const calm: ForYouSourceReads = {
  asks: [],
  sessions: { status: 'ready', rows: [] },
  vault: { status: 'ready', rows: [] },
  harness: { status: 'ready', rows: [] },
};

const waiting: ForYouSourceReads = {
  asks: [{ kind: 'ask', key: 's:1', agent: 'Claude', action: 'execute', target: null, request: 'Tidy the docs', since: NOW - 3_600_000, door: { to: '/$locale/topology/' } }],
  sessions: { status: 'ready', rows: [{ kind: 'session', worktreeId: 'w', worktree: 'feat-a', state: 'answer', firstSeenMs: NOW - 60_000 }] },
  vault: {
    status: 'ready',
    rows: [
      { kind: 'question', slug: 'capabilities/cache', line: 3, statement: 'Is the cache shared?', name: 'Cache', domain: 'Storage' },
      { kind: 'kept', slug: 'capabilities/billing', note: null, questions: ['Who owns refunds?', 'Which currency?'], name: 'Billing', domain: null },
    ],
  },
  harness: { status: 'ready', rows: [proposal] },
};

function renderView(reads: ForYouSourceReads, onOpen: (row: ForYouRow) => void = () => undefined) {
  const view = (next: ForYouSourceReads) => (
    <IntlProvider locale="en" messages={enMessages} timeZone="UTC">
      <NeedsInputView state="ready" reads={next} nowMs={NOW} onOpen={onOpen} />
    </IntlProvider>
  );
  const rendered = render(view(reads));
  return { ...rendered, update: (next: ForYouSourceReads) => rendered.rerender(view(next)) };
}

const rowTitles = () => screen.getAllByTestId('for-you-row').map((row) => row.firstElementChild?.textContent);

describe('Needs input', () => {
  it('says a calm day in one sentence with the privacy line and no row group heading', () => {
    renderView(calm);
    expect(screen.getByTestId('for-you')).toHaveAttribute('data-for-you-state', 'calm');
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(enMessages.workStatus.group.needsInput);
    expect(screen.getByTestId('for-you-calm')).toHaveTextContent(enMessages.forYou.calm);
    expect(screen.getByTestId('for-you-privacy')).toHaveTextContent(enMessages.forYou.privacy);
    expect(screen.queryByRole('heading', { level: 3 })).toBeNull();
    expect(screen.queryByTestId('for-you-head')).toBeNull();
  });

  it('heads the group with the count and the longest wait, stopped agents first, then decisions', () => {
    renderView(waiting);
    expect(screen.getByTestId('for-you-head')).toHaveTextContent('5 wait · the longest for 2 hours');
    expect(within(screen.getByTestId('for-you-group-stopped')).getByRole('heading', { level: 3 })).toHaveTextContent(enMessages.forYou.groupStopped);
    // A document row is named as the map names its concept; a question's second line adds its domain.
    expect(screen.getAllByTestId('for-you-row')[3]).toHaveTextContent('Cache · Storage');
    expect(rowTitles()).toEqual([
      'Claude wants to run a command',
      'Claude Code waits for your answer in feat-a',
      'Billing is kept for your decision',
      'Is the cache shared?',
      enMessages.forYou.harness.title,
    ]);
    expect(screen.getAllByTestId('for-you-row')[0]).toHaveAttribute('aria-current', 'true');
  });

  it('heads document rows alone with their count, since none of them carries a start time', () => {
    renderView({ ...calm, vault: waiting.vault });
    expect(screen.getByTestId('for-you-head')).toHaveTextContent(/^2 wait$/);
  });

  it('walks rows with Up and Down, shows each source only what it holds, and opens the row with Enter', () => {
    const onOpen = vi.fn();
    renderView(waiting, onOpen);
    const detail = () => screen.getByTestId('for-you-detail');
    expect(within(detail()).getByTestId('for-you-evidence')).toHaveTextContent('Asked while working on: “Tidy the docs”');
    expect(within(detail()).getByTestId('for-you-action')).toHaveTextContent(enMessages.forYou.action.conversation);

    const rows = screen.getAllByTestId('for-you-row');
    fireEvent.keyDown(rows[0]!, { key: 'ArrowDown' });
    expect(within(detail()).getByTestId('for-you-advice')).toHaveTextContent(enMessages.forYou.session.unread);
    fireEvent.keyDown(screen.getAllByTestId('for-you-row')[1]!, { key: 'ArrowDown' });
    expect(within(detail()).getByTestId('for-you-advice')).toHaveTextContent(enMessages.forYou.kept.noNote);
    expect(within(detail()).getByTestId('for-you-evidence')).toHaveTextContent('Who owns refunds?Which currency?');
    fireEvent.keyDown(screen.getAllByTestId('for-you-row')[2]!, { key: 'ArrowDown' });
    expect(within(detail()).getByTestId('for-you-advice')).toHaveTextContent(enMessages.forYou.question.noAdvice);
    expect(within(detail()).getByTestId('for-you-action')).toHaveTextContent(enMessages.forYou.action.unknowns);

    fireEvent.keyDown(screen.getAllByTestId('for-you-row')[3]!, { key: 'Enter' });
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ kind: 'question', slug: 'capabilities/cache' }));
  });

  it('draws the other rows with one line naming Harness while its read fails, and its proposals once it reads again', () => {
    const { update } = renderView({ ...waiting, harness: { status: 'failed' } });
    expect(screen.getByTestId('for-you-not-read')).toHaveTextContent('Harness proposals could not be read just now. Harness shows why.');
    expect(screen.getByRole('link', { name: 'Harness shows why' })).toHaveAttribute('href', '/architecture/');
    expect(screen.getAllByTestId('for-you-row')).toHaveLength(4);
    expect(screen.queryByText(enMessages.forYou.harness.title)).toBeNull();

    update(waiting);
    expect(screen.queryByTestId('for-you-not-read')).toBeNull();
    expect(screen.getAllByTestId('for-you-row')).toHaveLength(5);
    expect(screen.getByText(enMessages.forYou.harness.title)).toBeInTheDocument();
  });

  it('moves the selection to the next row when the selected one is settled', () => {
    const { update } = renderView(waiting);
    update({ ...waiting, asks: [] });
    const shown = screen.getAllByTestId('for-you-row').filter((row) => row.closest('[data-row-phase="leave"]') === null);
    expect(shown[0]).toHaveTextContent('Claude Code waits for your answer in feat-a');
    expect(shown[0]).toHaveAttribute('aria-current', 'true');
  });

  it('draws forty rows a group and forty more at a press', () => {
    const questions = Array.from({ length: GROUP_PAGE + 3 }, (_, line) => ({ kind: 'question' as const, slug: 'capabilities/cache', line, statement: `Question ${line}?`, name: null, domain: null }));
    renderView({ ...calm, vault: { status: 'ready', rows: questions } });
    expect(screen.getAllByTestId('for-you-row')).toHaveLength(GROUP_PAGE);
    fireEvent.click(screen.getByTestId('for-you-more-decisions'));
    expect(screen.getAllByTestId('for-you-row')).toHaveLength(GROUP_PAGE + 3);
  });
});
