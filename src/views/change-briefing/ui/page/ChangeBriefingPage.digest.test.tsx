import { openChanges, press, VAULT_ROOT } from '@/tests/helpers/change-briefing-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const GIT_READS = new Set(['git_change_briefing', 'git_source_briefing', 'git_briefing_repositories']);
const key = (name: string) => fireEvent.keyDown(document.activeElement!, { key: name });

describe('Changes page digest', () => {
  it('walks the groups by key and opens a change, its original and the Originals, reading only local Git', async () => {
    const page = await openChanges({ mode: 'digest' });
    const digest = await screen.findByTestId('change-digest');
    await waitFor(() => expect(within(digest).getAllByRole('heading')[0]).toHaveTextContent('33'));
    expect(page.bridge.probe.calls.map(call => call.command).filter(command => !GIT_READS.has(command))).toEqual([]);

    const listbox = within(screen.getByTestId('change-digest-groups')).getByRole('listbox');
    expect(digest.querySelectorAll('[aria-expanded]')).toHaveLength(0);
    expect(listbox.querySelectorAll('[role="option"][aria-selected="true"]')).toHaveLength(1);
    const option = (name: string) => within(listbox).getByRole('option', { name });
    option('map: 18 changes').focus();
    key('ArrowDown');
    await waitFor(() => expect(option('brand: 6 changes')).toHaveFocus());
    expect(option('brand: 6 changes')).toHaveAttribute('aria-selected', 'true');
    expect(within(screen.getByTestId('change-digest-group')).getAllByRole('heading')[0].textContent).toMatch(/^brand\s*6$/);
    key('End');
    await waitFor(() => expect(option('Other changes: 2 changes')).toHaveAttribute('aria-selected', 'true'));
    key('Home');
    await waitFor(() => expect(option('map: 18 changes')).toHaveFocus());
    expect(option('map: 18 changes')).toHaveAttribute('aria-selected', 'true');

    const rows = () => document.querySelectorAll<HTMLElement>('[data-digest-list="label:map"] [data-change-hash]');
    expect(rows()).toHaveLength(18);
    expect(screen.getAllByRole('link', { name: 'Checkout service' })[0].getAttribute('href')).toMatch(/\/topology\/\?p=/);
    const row = rows()[2];
    const title = row.getAttribute('title')!;
    expect(row).not.toHaveTextContent('(map)');
    press(row);
    expect(row).toHaveAttribute('aria-pressed', 'true');
    const detail = screen.getByTestId('change-detail');
    expect(detail.textContent).toMatch(/files? changed/);
    press(within(detail).getByRole('button', { name: `Read commit: ${title}` }));
    const reader = await waitFor(() => {
      const opened = document.querySelector<HTMLElement>('[data-commit-reader]')!;
      expect(within(opened).getAllByRole('heading').find(heading => heading.textContent?.includes(title))).toBeVisible();
      return opened;
    });
    expect(digest).not.toBeVisible();
    press(within(reader).getByRole('button', { name: 'Back to summary' }));
    await waitFor(() => expect(rows()[2]).toHaveFocus());
    expect(option('map: 18 changes')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByTestId('change-detail')).toHaveLength(1);
    press(within(screen.getByTestId('change-detail')).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByTestId('change-detail')).toBeNull());
    await waitFor(() => expect(rows()[2]).toHaveFocus());
    press(rows()[2]);
    expect(screen.getByTestId('change-detail')).toBeVisible();
    key('Escape');
    await waitFor(() => expect(screen.queryByTestId('change-detail')).toBeNull());
    await waitFor(() => expect(rows()[2]).toHaveFocus());

    const range = screen.getByTestId('briefing-range').textContent;
    const originals = screen.getByTestId('change-originals');
    press(originals);
    expect(await screen.findByTestId('briefing-prs')).toBeVisible();
    expect(screen.getByTestId('briefing-commits')).toBeVisible();
    expect(screen.getByTestId('briefing-source-browser')).toBeVisible();
    expect(screen.getByTestId('briefing-range')).toHaveTextContent(range!);
    press(screen.getByTestId('change-back-to-summary'));
    await waitFor(() => expect(originals).toHaveFocus());
    expect(screen.getByTestId('change-digest')).toBeVisible();
  });

  it('picks the group and change of a timeline mark', async () => {
    await openChanges({ mode: 'digest' });
    const timeline = await screen.findByTestId('change-digest-timeline');
    const marks = timeline.querySelectorAll<HTMLElement>('[data-timeline-mark]');
    expect(marks).toHaveLength(33);
    const mark = marks[26];
    expect(mark).toHaveAttribute('aria-label', '15:30: 1 change');
    mark.focus();
    fireEvent.focus(mark);
    await waitFor(() => expect(screen.getByTestId('change-digest-timeline-readout')).toHaveTextContent('15:30 · design(harness): tell guidance lines apart 2'));
    press(mark);
    const listbox = within(screen.getByTestId('change-digest-groups')).getByRole('listbox');
    await waitFor(() => expect(within(listbox).getByRole('option', { name: 'harness: 3 changes' })).toHaveAttribute('aria-selected', 'true'));
    const marked = document.querySelector<HTMLElement>(`[data-digest-list="label:harness"] [data-change-hash="${mark.getAttribute('data-timeline-mark')}"]`)!;
    expect(marked).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(marked).toHaveFocus());
    expect(screen.getByTestId('change-detail')).toBeVisible();
  });

  it('offers the latest changes from an empty period the person chose', async () => {
    await openChanges({ mode: 'digest-latest' });
    await screen.findByTestId('change-digest');
    press(screen.getByRole('button', { name: 'Next period' }));
    await waitFor(() => expect(screen.getByTestId('change-digest-empty')).toHaveTextContent('Nothing was merged in this period.'));
    expect(screen.queryByTestId('change-digest-groups')).toBeNull();
    press(screen.getByRole('button', { name: 'Go to the latest changes' }));
    await waitFor(() => expect(within(screen.getByTestId('change-digest')).getAllByRole('heading')[0]).toHaveTextContent('33'));
  });

  const MARK = 'docs: mark 1 concept still true against the code';
  /** Merged as it answers with `subjects`, each a commit that changed one concept document. */
  const withSubjects = (...subjects: string[]) => openChanges({
    mode: 'digest',
    wrap: (invoke) => async (command, args) => {
      const answer = await invoke(command, args) as { commits?: object[] };
      if (!command.endsWith('_briefing') || !answer?.commits?.length) return answer;
      return { ...answer, sourceRoot: VAULT_ROOT, commits: answer.commits.slice(0, subjects.length).map((commit, at) => ({ ...commit, subject: subjects[at], message: subjects[at], paths: ['capabilities/checkout.md'] })) };
    },
  });

  it('counts no commit Atlas made to record a check, and still lists it with the commits', async () => {
    await withSubjects(MARK, 'docs: undo still true on 1 concept', 'docs(refund): say who decides');
    const digest = await screen.findByTestId('change-digest');
    expect(within(digest).getAllByRole('heading')[0]).toHaveTextContent(/^1$/);
    expect(digest).not.toHaveTextContent('still true');
    press(screen.getByTestId('change-originals'));
    press(await screen.findByTestId('briefing-commits'));
    expect(document.querySelectorAll('[data-commit-hash]')).toHaveLength(3);
  });

  it('says a day with only those commits has nothing merged', async () => {
    await withSubjects(MARK);
    expect(await screen.findByTestId('change-digest-empty')).toHaveTextContent('Nothing was merged in this period.');
  });

  /** Merged with these commits' paths, read in the repository that holds the map. */
  const withPaths = (...paths: string[][]) => openChanges({
    mode: 'digest',
    wrap: (invoke) => async (command, args) => {
      const answer = await invoke(command, args) as { commits?: { paths: string[] }[] };
      if (!command.endsWith('_briefing') || !answer?.commits?.length) return answer;
      return { ...answer, sourceRoot: VAULT_ROOT, commits: answer.commits.slice(0, paths.length).map((commit, at) => ({ ...commit, paths: paths[at] })) };
    },
  });

  it('says a change that only edited concept documents did that, never that it touched code no concept cites', async () => {
    await withPaths(['capabilities/checkout.md'], ['domains/orders.md', 'capabilities/checkout.md']);
    const digest = await screen.findByTestId('change-digest');
    expect(within(digest).getByTestId('change-digest-story')).toHaveTextContent(/^2 changes edited concept documents on the map\./);
    expect(digest).not.toHaveTextContent('no concept cites');
    expect(digest).not.toHaveTextContent('the map is unchanged');
    expect(screen.queryByTestId('change-digest-map-reach')).toBeNull();
  });

  it('counts code, documents and code outside the map apart', async () => {
    await withPaths(['src/features/checkout/service.ts'], ['capabilities/checkout.md'], ['tools/lint.mjs']);
    const story = await screen.findByTestId('change-digest-story');
    expect(story).toHaveTextContent('1 change touched code behind Checkout service on the map.');
    expect(story).toHaveTextContent('1 change edited concept documents on the map. 1 change touched only files no concept cites by path.');
  });
});
