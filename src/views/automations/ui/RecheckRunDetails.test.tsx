import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import enMessages from '../../../../messages/en.json';
import koMessages from '../../../../messages/ko.json';
import type { RecheckRecord, RoundPassEntry } from '@/entities/library-round';

vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));
vi.mock('@/entities/vault-session', () => ({
  useLocalVaultState: () => ({
    manifest: {
      docs: [
        { slug: 'capabilities/pay', title: 'Pay an invoice' },
        { slug: 'capabilities/ship', title: 'Ship an order' },
        { slug: 'capabilities/keys', title: 'Rotate keys' },
        { slug: 'capabilities/refund', title: 'Refund a payment' },
      ],
    },
  }),
}));

const { RecheckResults, RecheckRunLines, useRecheckLead } = await import('./RecheckRunDetails');

const RECHECK: RecheckRecord = {
  head: 'a'.repeat(40),
  commit: 'b'.repeat(40),
  sentBytes: 41_200,
  waiting: 3,
  skippedUncommitted: 1,
  ignored: 1,
  concepts: [
    { slug: 'capabilities/pay', path: 'capabilities/pay.md', outcome: 'accurate', files: ['src/pay.ts'] },
    { slug: 'capabilities/ship', path: 'capabilities/ship.md', outcome: 'outdated', files: ['src/ship.ts'], reason: 'Shipping now retries twice.', passage: 'Ships once.' },
    { slug: 'capabilities/keys', path: 'capabilities/keys.md', outcome: 'left', files: [], leftReason: 'refused-path', leftPath: '.env.production' },
    { slug: 'capabilities/refund', path: 'capabilities/refund.md', outcome: 'left', files: ['src/refund.ts'], leftReason: 'cut-unread', leftPath: 'src/refund.ts' },
  ],
} as RecheckRecord;

const RUN = {
  v: 1, id: 'p-recheck', roundId: 'r-recheck', roundName: 'Recheck changed concepts', kind: 'recheck',
  startedAt: '2026-11-26T09:00:00.000Z', endedAt: '2026-11-26T09:02:00.000Z', outcome: 'rechecked', checked: 4,
  stale: [], written: ['capabilities/pay.md'], refused: [], called: [], agentTurns: 1, summary: '', trigger: 'clock', recheck: RECHECK,
} as unknown as RoundPassEntry;

const withIntl = (node: React.ReactNode) => <IntlProvider locale="en" messages={enMessages}>{node}</IntlProvider>;

describe('a recheck run', () => {
  it('says what it sent, what waits, and what it skipped or could not place', () => {
    render(withIntl(<RecheckRunLines recheck={RECHECK} />));
    const lines = screen.getByTestId('recheck-run-lines');
    expect(lines).toHaveTextContent('Sent 41 kB of documents and code changes to the agent.');
    expect(lines).toHaveTextContent('3 more concepts wait for the next run.');
    expect(lines).toHaveTextContent('1 concept was skipped');
    expect(lines).toHaveTextContent('1 answer named a concept that was not in this run');
  });

  it('says the history could not record an undo that was committed', async () => {
    const onUndo = vi.fn(async () => ({ outcome: 'undone' as const, undone: ['capabilities/pay.md'], skipped: [], detail: null, unrecorded: true }));
    render(withIntl(<RecheckResults entry={RUN} recheck={RECHECK} ledger={[RUN]} onUndo={onUndo} />));
    fireEvent.click(screen.getByTestId('recheck-view-results'));
    const dialog = await screen.findByTestId('recheck-results-dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pay an invoice' }));
    fireEvent.click(within(dialog).getByTestId('recheck-undo-concept'));
    expect(await within(dialog).findByTestId('recheck-undo-answer')).toHaveTextContent(enMessages.automations.recheck.undo.unrecorded);
  });

  it.each([
    [{ reason: 'git' as const, detail: 'no name or email for commits' }, `Not undone. ${enMessages.failures['git-identity-missing']}`],
    [{ reason: 'git' as const, detail: "a signing program this repository's own config names" }, `Not undone. ${enMessages.failures['git-repository-signer']}`],
    [{ reason: 'branch' as const, detail: 'main' }, "Not undone: main is the remote's default branch"],
  ])('says why Git can make no commit for an undo: %o', async (hold, sentence) => {
    const onUndo = vi.fn(async () => ({ outcome: 'held' as const, undone: [], skipped: [], detail: null, hold }));
    render(withIntl(<RecheckResults entry={RUN} recheck={RECHECK} ledger={[RUN]} onUndo={onUndo} />));
    fireEvent.click(screen.getByTestId('recheck-view-results'));
    const dialog = await screen.findByTestId('recheck-results-dialog');
    fireEvent.click(within(dialog).getByTestId('recheck-undo-run'));
    expect(await within(dialog).findByTestId('recheck-undo-answer')).toHaveTextContent(sentence);
  });

  it('says a refused undo is not confirmed, and folds Git\'s words whole under Details', async () => {
    const raw = "fatal: Unable to create '/a/.git/index.lock': File exists.";
    const onUndo = vi.fn(async () => ({ outcome: 'refused' as const, undone: [], skipped: ['capabilities/ship.md'], detail: raw }));
    render(withIntl(<RecheckResults entry={RUN} recheck={RECHECK} ledger={[RUN]} onUndo={onUndo} />));
    fireEvent.click(screen.getByTestId('recheck-view-results'));
    const dialog = await screen.findByTestId('recheck-results-dialog');
    fireEvent.click(within(dialog).getByTestId('recheck-undo-run'));
    const answer = await within(dialog).findByTestId('recheck-undo-answer');
    expect(answer).toHaveTextContent('The undo is not confirmed');
    expect(answer).toHaveTextContent('capabilities/ship.md');
    expect(dialog).not.toHaveTextContent('index.lock');
    fireEvent.click(within(dialog).getByRole('button', { name: enMessages.acpChat.trouble.details }));
    expect(await within(dialog).findByText(raw)).toBeVisible();
  });

  it('shows each concept with the reason it was left, and undoes one concept from the keyboard', async () => {
    const onUndo = vi.fn(async () => ({ outcome: 'undone' as const, commit: 'c'.repeat(40), undone: ['capabilities/pay.md'], skipped: [], detail: null }));
    render(withIntl(<RecheckResults entry={RUN} recheck={RECHECK} ledger={[RUN]} onUndo={onUndo} />));
    fireEvent.click(screen.getByTestId('recheck-view-results'));
    const dialog = await screen.findByTestId('recheck-results-dialog');
    const detail = within(dialog).getByTestId('recheck-result-detail');
    expect(detail).toHaveTextContent('Pay an invoice');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Ship an order' }));
    expect(detail).toHaveTextContent("The agent's reason: Shipping now retries twice.");
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rotate keys' }));
    expect(detail).toHaveTextContent('Atlas does not send .env.production to an agent');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Refund a payment' }));
    expect(detail).toHaveTextContent('too long to send whole and the agent did not read the file');

    const pay = within(dialog).getByRole('button', { name: 'Pay an invoice' });
    fireEvent.click(pay);
    fireEvent.click(within(dialog).getByTestId('recheck-undo-concept'));
    expect(await within(dialog).findByTestId('recheck-undo-answer')).toHaveTextContent('Put 1 document back as it was before this run and committed that.');
    expect(onUndo).toHaveBeenCalledWith('p-recheck', ['capabilities/pay.md']);
    await waitFor(() => expect(pay).toHaveFocus());
  });
});

function Lead({ recheck }: { recheck: RecheckRecord }) {
  return <p data-testid="lead">{useRecheckLead()(RUN, recheck).text}</p>;
}

it('says of a document saved after Git read it only that file and commit differ', () => {
  const [pay, ship] = ['capabilities/pay.md', 'capabilities/ship.md'];
  const commitHolds = enMessages.automations.recheck.commitRewritten.replace('{files}', pay);
  const fileDiffers = enMessages.changeBriefing.recheck.diskDiffers.replace('{names}', ship);
  const saved = { ...RECHECK, error: 'commit-rewritten' as const, diskDiffers: [ship] };
  const { rerender } = render(withIntl(<Lead recheck={{ ...saved, rewritten: [pay] }} />));
  expect(screen.getByTestId('lead').textContent).toBe(`${commitHolds} ${fileDiffers}`);
  rerender(withIntl(<Lead recheck={saved} />));
  expect(screen.getByTestId('lead').textContent).toBe(fileDiffers);
});

describe('a recheck Git holds back, on a Korean screen', () => {

  it.each([
    ['no commit yet', 'git-no-commit'],
    ['detached HEAD', 'git-detached-head'],
    ['rebase in progress', 'git-rebase-open'],
    ['merge in progress', 'git-merge-open'],
    ['cherry-pick in progress', 'git-cherry-pick-open'],
    ['revert in progress', 'git-revert-open'],
    ['bisect in progress', 'git-bisect-open'],
    ['not a Git repository', 'git-not-a-repository'],
    ["a filter only this repository's own config names", 'git-repository-filter'],
    ['words no list here knows', 'git-not-ready'],
  ] as const)(
    'says in words that it waits because of %s', (detail, sentence) => {
      for (const recheck of [
        { ...RECHECK, hold: { reason: 'git', detail } },
        { ...RECHECK, error: 'commit-held', hold: { reason: 'git', detail } },
      ] as RecheckRecord[]) {
        const { unmount } = render(<IntlProvider locale="ko" messages={koMessages}><Lead recheck={recheck} /></IntlProvider>);
        expect(screen.getByTestId('lead')).toHaveTextContent(koMessages.failures[sentence]);
        expect(screen.getByTestId('lead')).not.toHaveTextContent(detail);
        unmount();
      }
    });
});
