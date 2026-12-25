import { openChanges } from '@/tests/helpers/change-briefing-page-harness';
import type { OperationFakes } from '@/tests/helpers/fake-operations';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';
import type { FinishedWork, LastWorkRead } from '@/shared/contract/git-history';

/** Where `site-data serve` holds the repository around the folder. */
const REPOSITORY = '/repository';
const CITED = 'src/features/checkout/service.ts';
const uncited = Array.from({ length: 7 }, (_, at) => `src/cart/part-${at}.ts`);
const WORK: FinishedWork = {
  sourceRoot: REPOSITORY, head: 'a'.repeat(40), base: 'b'.repeat(40), tip: 'c'.repeat(40), branch: 'main', commitsAhead: null,
  subject: 'fix(cart): keep the limit', message: 'fix(cart): keep the limit', committedAt: '2026-12-01T06:33:00.000Z',
  files: [...uncited, CITED].map((path) => ({ path, lines: { added: 2, removed: 1 } })), filesLeftOut: 0, passedOver: 2,
};

const reading = (last: LastWorkRead | 'refused'): OperationFakes => ({
  last_work: () => (last === 'refused' ? { refused: { code: 'deadline-passed', class: 'not-now', retry: { kind: 'after', afterMs: 1000 } } } : last),
});

async function openMerged(last: LastWorkRead | 'refused') {
  const page = await openChanges({ operations: reading(last) });
  fireEvent.click(await screen.findByTestId('changes-tab-merged'));
  return page;
}

const rowOf = (path: string) => within(document.querySelector<HTMLElement>(`[data-path="${path}"]`)!).getAllByRole('button')[0]!;

describe('the last work on Merged', () => {
  it('lists a file only a component cites as cited, before five of the files none cites', async () => {
    await openMerged({ kind: 'found', work: WORK });
    const cited = await screen.findByTestId('last-work-cited');
    expect(within(cited).getAllByTestId('last-work-file').map((row) => row.dataset.path)).toEqual([CITED]);
    expect(cited).toHaveTextContent('Checkout service');
    expect(screen.getByTestId('last-work-title')).toHaveTextContent('keep the limit');
    expect(screen.getByTestId('last-work-sentence')).toHaveTextContent('8 code files changed. 1 is cited on the map and 7 are not. 2 later works changed no code.');
    const rest = screen.getByTestId('last-work-uncited');
    expect(within(rest).getAllByTestId('last-work-file')).toHaveLength(5);
    fireEvent.click(screen.getByTestId('last-work-more'));
    expect(within(rest).getAllByTestId('last-work-file')).toHaveLength(7);
  });

  it.each<[string, Partial<FinishedWork>, string, boolean]>([
    ['a branch of several commits by its name', { branch: 'feat/cart', commitsAhead: 61 }, 'feat/cart', true],
    ['a branch of one commit by that commit', { branch: 'feat/cart', commitsAhead: 1 }, 'keep the limit', false],
    ['commits on no branch by the newest', { branch: null, commitsAhead: 3 }, 'keep the limit', false],
  ])('titles %s', async (_, work, title, saysNewest) => {
    await openMerged({ kind: 'found', work: { ...WORK, ...work } });
    expect((await screen.findByTestId('last-work-title')).textContent).toBe(title);
    expect(screen.getByTestId('last-work').textContent?.includes('newest: keep the limit')).toBe(saysNewest);
  });

  it('opens and closes changed lines under their row, and stands as it was left after a visit elsewhere', async () => {
    const page = await openMerged({ kind: 'found', work: WORK });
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
    ['in a clone of the newest commits alone', { kind: 'unread', why: 'history-cut' }, 'Only the newest commits of this repository were cloned, so what the last work changed is not known here.'],
    ['when Git cannot be read', { kind: 'unread', why: 'unreadable' }, 'The last work could not be read from Git.'],
    ['when the read is refused', 'refused', 'The last work could not be read from Git.'],
    ['when no work changed code', { kind: 'no-code', passedOver: 3 }, 'The last 3 works changed only documents, tests or data.'],
  ])('leaves the changes below alone %s', async (_, last, line) => {
    await openMerged(last);
    expect(await screen.findByTestId('change-digest-title')).toBeVisible();
    if (line === null) await waitFor(() => expect(screen.queryByTestId('last-work-line')).toBeNull());
    else await waitFor(() => expect(screen.getByTestId('last-work-line')).toHaveTextContent(line));
    expect(screen.queryByTestId('last-work')).toBeNull();
  });

  it('asks which concepts cite the files again at each look at Git, so a code folder connected since counts', async () => {
    const looks: number[] = [];
    await openChanges({
      operations: reading({ kind: 'found', work: WORK }),
      wrap: (invoke) => async (command, args) => {
        if ((args.question as { ask?: string } | undefined)?.ask === 'concepts-of') looks.push(args.look as number);
        return invoke(command, args);
      },
    });
    await screen.findByTestId('last-work-cited');
    let look = 0;
    act(() => { look = lookAtGitAgain(); });
    await waitFor(() => expect(looks.at(-1)).toBe(look));
  });

  it.each<[string, Partial<FinishedWork>, string]>([
    ['one cited file', { files: WORK.files.slice(-1) }, '1 code file changed. It is cited on the map.'],
    ['one file none cites', { files: WORK.files.slice(0, 1) }, '1 code file changed. It is not cited on the map.'],
    ['no cited file', { files: WORK.files.slice(0, 3) }, '3 code files changed. None is cited on the map.'],
    ['files past the listed ones', { files: WORK.files.slice(0, 3), filesLeftOut: 9 }, '12 code files changed. Of the 3 that changed most, 0 are cited on the map and 3 are not.'],
  ])('says how many files of a work with %s are cited', async (_, change, sentence) => {
    await openMerged({ kind: 'found', work: { ...WORK, passedOver: 0, ...change } });
    expect((await screen.findByTestId('last-work-sentence')).textContent).toBe(sentence);
  });

  it.each<[string, { status: string; patch: string }, string, boolean]>([
    ['whose lines are withheld', { status: 'withheld', patch: '' }, 'This file may hold a secret, so its changed lines are not shown.', false],
    ['that is new and empty', { status: 'measured', patch: 'diff --git a/a b/a\nnew file mode 100644\n' }, 'This file is new and empty.', false],
    ['that could not be read', { status: 'unavailable', patch: '' }, "This file's changed lines could not be read.", true],
  ])('says why a file %s shows no line, with a retry only where one can help', async (_, patch, words, canRetry) => {
    await openChanges({
      operations: reading({ kind: 'found', work: WORK }),
      wrap: (invoke) => async (command, args) => (command === 'git_source_briefing_patch' ? { truncated: false, ...patch } : invoke(command, args)),
    });
    expect(await screen.findByText(words)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Retry diff' }) !== null).toBe(canRetry);
  });
});

describe('the tab Review opens on', () => {
  const selected = () => screen.getAllByRole('tab').filter((tab) => tab.getAttribute('aria-selected') === 'true').map((tab) => tab.dataset.testid);

  it('is Merged where nothing is to review, with the period first, and no other tab is drawn before it', async () => {
    await openChanges({ operations: { last_work: () => ({ kind: 'found', work: WORK }) } });
    await waitFor(() => expect(screen.getAllByRole('tab')).toHaveLength(3));
    const work = await screen.findByTestId('last-work');
    expect(selected()).toEqual(['changes-tab-merged']);
    expect(work.compareDocumentPosition(screen.getByTestId('change-digest-title')) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it('stays the one a person chose, and does not move when a work arrives', async () => {
    let read: LastWorkRead = { kind: 'unread', why: 'no-history' };
    let citationsAsked = 0;
    const page = await openChanges({
      operations: { last_work: () => read },
      wrap: (invoke) => async (command, args) => {
        const answer = await invoke(command, args);
        if ((args.question as { ask?: string } | undefined)?.ask === 'concepts-of') citationsAsked += 1;
        return answer;
      },
    });
    await waitFor(() => expect(selected()).toEqual(['changes-tab-merged']));
    read = { kind: 'found', work: WORK };
    act(() => { lookAtGitAgain(); });
    await waitFor(() => expect(citationsAsked).toBe(1));
    await act(async () => undefined);
    expect(selected()).toEqual(['changes-tab-merged']);
    fireEvent.click(screen.getByTestId('changes-tab-merged'));
    await page.leaveAndReturn();
    expect(selected()).toEqual(['changes-tab-merged']);
  });
});
