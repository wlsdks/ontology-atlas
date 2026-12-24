import { openChanges, type ChangesOptions } from '@/tests/helpers/change-briefing-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { FinishedWork, LastWorkRead } from '@/shared/contract/git';

/** Where `site-data serve` holds the repository around the folder. */
const REPOSITORY = '/repository';
const CITED = 'src/features/checkout/service.ts';
const uncited = Array.from({ length: 7 }, (_, at) => `src/cart/part-${at}.ts`);
const WORK: FinishedWork = {
  sourceRoot: REPOSITORY, head: 'a'.repeat(40), base: 'b'.repeat(40), tip: 'c'.repeat(40), branch: 'main', commitsAhead: null,
  subject: 'fix(cart): keep the limit', message: 'fix(cart): keep the limit', committedAt: '2026-12-01T06:33:00.000Z',
  files: [...uncited, CITED].map((path) => ({ path, lines: { added: 2, removed: 1 } })), filesLeftOut: 0, passedOver: 2,
};

const reading = (last: LastWorkRead | 'refused'): NonNullable<ChangesOptions['wrap']> => (invoke) => async (command, args) => {
  if (command !== 'last_work') return invoke(command, args);
  if (last === 'refused') throw { code: 'late', class: 'late', retry: { kind: 'never' } };
  return last;
};

async function openReview(last: LastWorkRead | 'refused') {
  const page = await openChanges({ wrap: reading(last) });
  fireEvent.click(await screen.findByTestId('changes-tab-recheck'));
  return page;
}

const rowOf = (path: string) => within(document.querySelector<HTMLElement>(`[data-path="${path}"]`)!).getAllByRole('button')[0]!;

describe('the last work on Review', () => {
  it('lists a file only a component cites as cited, before five of the files none cites', async () => {
    await openReview({ kind: 'found', work: WORK });
    const cited = await screen.findByTestId('last-work-cited');
    expect(within(cited).getAllByTestId('last-work-file').map((row) => row.dataset.path)).toEqual([CITED]);
    expect(cited).toHaveTextContent('Checkout service');
    expect(screen.getByTestId('last-work-title')).toHaveTextContent('keep the limit');
    expect(screen.getByTestId('last-work-sentence')).toHaveTextContent('8 code files changed, and 1 is cited on the map. 2 later works changed no code.');
    const rest = screen.getByTestId('last-work-uncited');
    expect(within(rest).getAllByTestId('last-work-file')).toHaveLength(5);
    fireEvent.click(screen.getByTestId('last-work-more'));
    expect(within(rest).getAllByTestId('last-work-file')).toHaveLength(7);
  });

  it('opens and closes changed lines under their row, and stands as it was left after a visit elsewhere', async () => {
    const page = await openReview({ kind: 'found', work: WORK });
    await screen.findByTestId('last-work-cited');
    const [other] = uncited;
    rowOf(other!).focus();
    fireEvent.click(rowOf(other!));
    expect(rowOf(other!)).toHaveFocus();
    expect(rowOf(CITED)).toHaveAttribute('aria-expanded', 'true');
    await waitFor(() => expect(screen.getAllByTestId('last-work-lines')).toHaveLength(2));
    fireEvent.click(rowOf(CITED));
    expect(rowOf(CITED)).toHaveAttribute('aria-expanded', 'false');

    const asked = page.bridge.calls('git_source_briefing_patch').length;
    await page.leaveAndReturn();
    await screen.findByTestId('last-work-cited');
    expect(rowOf(CITED)).toHaveAttribute('aria-expanded', 'false');
    expect(rowOf(other!)).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('last-work-lines')).toHaveTextContent('limit = 20');
    expect(page.bridge.calls('git_source_briefing_patch')).toHaveLength(asked);
  });

  it.each<[string, LastWorkRead | 'refused', string | null]>([
    ['outside Git', { kind: 'unread', why: 'no-history' }, null],
    ['with a code folder it cannot reach', { kind: 'unread', why: 'code-unreached' }, 'The code folder connected to this map cannot be read, so its last work is not shown.'],
    ['when Git cannot be read', { kind: 'unread', why: 'unreadable' }, 'The last work could not be read from Git.'],
    ['when the read is refused', 'refused', 'The last work could not be read from Git.'],
    ['when no work changed code', { kind: 'no-code', passedOver: 3 }, 'The last 3 works changed only documents, tests or data.'],
  ])('leaves the list below alone %s', async (_, last, line) => {
    await openReview(last);
    expect(await screen.findByTestId('recheck-section')).toBeVisible();
    if (line === null) await waitFor(() => expect(screen.queryByTestId('last-work-line')).toBeNull());
    else await waitFor(() => expect(screen.getByTestId('last-work-line')).toHaveTextContent(line));
    expect(screen.queryByTestId('last-work')).toBeNull();
  });
});
