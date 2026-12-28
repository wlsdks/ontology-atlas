import { fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import ko from '../../../../messages/ko.json';
import { memoryRoundLedger } from '@/tests/helpers/round-files';
import { RoundsLedger } from '@/widgets/round-ledger';

vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));
vi.mock('@/entities/vault-session', () => ({ useLocalVaultState: () => ({ manifest: null }) }));

const { AutomationRunHistory } = await import('./AutomationRunHistory');

/**
 * Lines `rounds-ledger.jsonl` already holds from before the failure text was folded: a run's failure
 * is read when shown, so an old line needs no rewriting.
 */
const AT = { startedAt: '2026-12-01T03:00:00.000Z', endedAt: '2026-12-01T03:01:00.000Z' };
const FAILED = { v: 1, id: 'run', roundId: 'r', roundName: 'Nightly', ...AT, outcome: 'failed', checked: 0, stale: [], written: [], refused: [], called: [], agentTurns: 0, summary: '', trigger: 'clock' };
const RECHECK = { concepts: [], sentBytes: 0, waiting: 0, skippedUncommitted: 0, ignored: 0 };
const MAP_CHECK = { v: 1, id: 'run', roundId: 'r', roundName: 'Nightly', kind: 'mapCheck', trigger: 'clock', ...AT, outcome: 'notChecked', end: 'failedGit', counts: null, branch: null, otherBranch: null, wallMs: 1, cpuMs: 1 };
const LOCK = "fatal: Unable to create '/a/.git/index.lock': File exists.";
const COPY = '.ontology-atlas/undone/run/';

type Messages = typeof en;
const LANGUAGES: readonly (readonly [string, Messages])[] = [['en', en], ['ko', ko as unknown as Messages]];

/** The line, what its sentence must hold in each language, and the text only Details may hold. */
const LINES: readonly (readonly [string, Record<string, unknown>, (m: Messages) => string, string])[] = [
  ['a thrown message', { ...FAILED, kind: 'ontology', summary: 'The bundled helper could not be reached.' }, (m) => m.automations.failedError, 'The bundled helper could not be reached.'],
  ['a file system error', { ...FAILED, kind: 'ontology', summary: 'Operation not permitted (os error 1)' }, (m) => m.automations.failedError, 'Operation not permitted (os error 1)'],
  ['a known code', { ...FAILED, kind: 'ontology', summary: 'vault-path-missing: /a/b' }, (m) => m.failures['vault-path-missing'], 'vault-path-missing: /a/b'],
  ['a recheck that threw', { ...FAILED, kind: 'recheck', summary: 'task 41 panicked', recheck: RECHECK }, (m) => m.automations.failedError, 'task 41 panicked'],
  ['a refused commit with documents put back', { ...FAILED, kind: 'recheck', recheck: { ...RECHECK, error: 'commit-refused', detail: LOCK, restored: 2, copy: COPY } }, () => COPY, LOCK],
  ['a refused commit with nothing put back', { ...FAILED, kind: 'recheck', recheck: { ...RECHECK, error: 'commit-refused', detail: LOCK, restored: 0 } }, (m) => m.automations.recheck.commitRefusedUnrestored, LOCK],
  ['a refused commit whose copy was not kept', { ...FAILED, kind: 'recheck', recheck: { ...RECHECK, error: 'commit-refused', detail: LOCK, restored: 2 } }, (m) => m.automations.recheck.commitRefusedUnrestored, LOCK],
  ['a commit Git did not finish in time', { ...FAILED, kind: 'recheck', recheck: { ...RECHECK, error: 'commit-refused', detail: 'git-timeout: commit', restored: 2, copy: COPY } }, () => COPY, 'git-timeout: commit'],
  ['a schedule held after a refusal', { ...FAILED, kind: 'recheck', recheck: { ...RECHECK, hold: { reason: 'refused', detail: 'git-timeout: commit' } } }, (m) => m.automations.recheck.heldRefused, 'git-timeout: commit'],
  ['a map check Git did not answer', { ...MAP_CHECK, detail: 'git log failed: fatal: bad object HEAD' }, (m) => m.automations.mapCheck.failed.git, 'git log failed: fatal: bad object HEAD'],
];

async function readLine(line: Record<string, unknown>) {
  const { passes, mapChecks } = await memoryRoundLedger(`${JSON.stringify(line)}\n`).read();
  const [run] = [...passes, ...mapChecks];
  if (!run) throw new Error('the ledger did not read the line');
  return { run, passes };
}

async function expectFolded(container: HTMLElement, sentence: string, raw: string, details: string) {
  expect(container).toHaveTextContent(sentence);
  expect(container).not.toHaveTextContent(raw);
  fireEvent.click(within(container).getByRole('button', { name: details }));
  expect(await within(container).findByText(raw)).toBeVisible();
}

describe.each(LANGUAGES)('a failed run the ledger kept, read in %s', (locale, messages) => {
  it.each(LINES)('shows one sentence for %s and folds the machine text', async (_, line, sentence, raw) => {
    const { run } = await readLine(line);
    const { container } = render(
      <IntlProvider locale={locale} messages={messages}><AutomationRunHistory entries={[run]} named /></IntlProvider>,
    );
    await expectFolded(container, sentence(messages), raw, messages.agentTalk.trouble.details);
  });

  it('leads to Agents from a run whose account kept it from starting, in both histories', async () => {
    const { run, passes } = await readLine({ ...FAILED, kind: 'consistency', summary: 'talk-open-account-folder-gone' });
    const { rerender } = render(<IntlProvider locale={locale} messages={messages}><AutomationRunHistory entries={[run]} named /></IntlProvider>);
    expect(screen.getByRole('link', { name: messages.automations.openAgents })).toBeVisible();
    rerender(<IntlProvider locale={locale} messages={messages}><RoundsLedger entries={passes} locale={locale} /></IntlProvider>);
    expect(screen.getByRole('link', { name: messages.library.rounds.ledger.openAgents })).toBeVisible();
  });

  it('folds it in the documents history too', async () => {
    const raw = 'sources/a.pdf: Operation not permitted (os error 1)';
    const { passes } = await readLine({ ...FAILED, kind: 'consistency', summary: raw });
    render(<IntlProvider locale={locale} messages={messages}><RoundsLedger entries={passes} locale={locale} /></IntlProvider>);
    await expectFolded(screen.getByTestId('round-ledger-pass-run'), messages.library.rounds.ledger.failedError, raw, messages.agentTalk.trouble.details);
  });

  it('says Atlas closed before a run finished, in both histories', async () => {
    const { run, passes } = await readLine({ ...FAILED, kind: 'consistency', agentTurns: 1, note: 'cut-short' });
    render(
      <IntlProvider locale={locale} messages={messages}>
        <AutomationRunHistory entries={[run]} named />
        <RoundsLedger entries={passes} locale={locale} />
      </IntlProvider>,
    );
    for (const history of ['automations-history', 'round-ledger-pass-run']) {
      expect(screen.getByTestId(history)).toHaveTextContent(messages.automations.runCutShort);
    }
  });
});

it('offers no Details for a refused commit that kept no text', async () => {
  const { run } = await readLine({ ...FAILED, kind: 'recheck', recheck: { ...RECHECK, error: 'commit-refused', restored: 0 } });
  render(<IntlProvider locale="en" messages={en}><AutomationRunHistory entries={[run]} named /></IntlProvider>);
  expect(screen.queryByRole('button', { name: en.agentTalk.trouble.details })).not.toBeInTheDocument();
});

it('says a check was not saved because a newer Atlas wrote the result, and shows no code', async () => {
  const { run } = await readLine({ ...MAP_CHECK, end: 'failedRecord', detail: 'written-by-newer-atlas' });
  const { container } = render(<IntlProvider locale="en" messages={en}><AutomationRunHistory entries={[run]} named /></IntlProvider>);
  expect(container).toHaveTextContent('This check does not count: a newer Atlas wrote .ontology-atlas/map-check-result.json');
  expect(container).not.toHaveTextContent('written-by-newer-atlas');
});
