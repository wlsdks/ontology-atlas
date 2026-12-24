import { openChanges, press } from '@/tests/helpers/change-briefing-page-harness';
import { LARGE_HISTORY, releasesBridge, SMALL_HISTORY } from '@/tests/helpers/change-releases-bridge';
import type { ReleaseHistory } from '@/tests/e2e/projects/change-release-histories';
import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const PAGE_ROWS = 40;
/** A list that does not change for this long reads and mutates nothing. */
const REST_WINDOW_MS = 60_000;

async function openByRelease(history: ReleaseHistory, options: { holdWalks?: boolean } = {}) {
  const releases = releasesBridge(history, options);
  const page = await openChanges({ wrap: releases.wrap });
  // Merged stays behind To recheck until the recheck list is read and found empty.
  press(await screen.findByRole('radio', { name: 'By release' }));
  return { page, releases };
}

const row = (name: string) => document.querySelector<HTMLElement>(`[data-release-row="${name}"]`)!;
const findRow = (name: string) => waitFor(() => { expect(row(name)).not.toBeNull(); return row(name); });

describe('Changes page by release', () => {
  afterEach(() => vi.useRealTimers());

  it('names the recorded concept whose file changed between two tags, and says so when none did', async () => {
    await openByRelease(SMALL_HISTORY);
    press(await findRow('v1.1.1'));
    await waitFor(() => expect(screen.getByTestId('release-heading')).toHaveTextContent('v1.1.1'));
    await waitFor(() => expect(screen.getByTestId('release-concepts')).toHaveTextContent('No concept cites a file that changed in this release.'));
    expect(within(screen.getByTestId('release-concepts')).queryAllByRole('link')).toHaveLength(0);
    press(row('v1.1.0'));
    expect(row('v1.1.0')).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(screen.getByTestId('release-heading')).toHaveTextContent('v1.1.0'));
    const concept = await within(await screen.findByTestId('release-concepts')).findByRole('link', { name: 'Checkout service: 3 changes' });
    expect(concept.getAttribute('href')).toMatch(/\/topology\/\?p=/);
  });

  it('says how many files of a release were not looked for, never that no concept cites one', async () => {
    const releases = releasesBridge(SMALL_HISTORY);
    await openChanges({ wrap: invoke => async (command, args) => {
      const question = args.question as { ask?: string; paths?: string[] } | undefined;
      if (question?.ask !== 'concepts-of') return releases.wrap(invoke)(command, args);
      return { answer: 'concepts-of', files: question.paths!.map(() => ({ kind: 'not-looked-at', why: 'several-folders' })) };
    } });
    press(await screen.findByRole('radio', { name: 'By release' }));
    press(await findRow('v1.1.1'));
    await waitFor(() => expect(screen.getByTestId('release-heading')).toHaveTextContent('v1.1.1'));
    await waitFor(() => expect(screen.getByTestId('release-concepts')).toHaveTextContent('8 files not looked for on the map'));
    expect(screen.getByTestId('release-concepts')).not.toHaveTextContent('No concept cites');
  });

  it('a repository picked alone draws no concept strip and reads only its own tags', async () => {
    const { releases } = await openByRelease(SMALL_HISTORY);
    press(await screen.findByRole('button', { name: /Change repository$/ }));
    // The folder's own list stays until the repository's replaces it, so a row pressed before then is lost.
    await waitFor(() => {
      const byRelease = within(screen.getByTestId('change-grouping')).getByRole('radio', { name: 'By release' });
      if (byRelease.getAttribute('aria-checked') !== 'true') press(byRelease);
      expect(releases.probe.calls.some(call => call.command === 'git_source_releases')).toBe(true);
    });
    press(await findRow('v1.1.0'));
    await waitFor(() => expect(screen.getByTestId('release-heading')).toHaveTextContent('v1.1.0'));
    expect(await screen.findByTestId('change-digest')).toBeVisible();
    expect(screen.queryByTestId('release-concepts')).toBeNull();
  });

  it('names why there is no release to read in Commits & PRs, and never blames the folder', async () => {
    await openByRelease({ ...SMALL_HISTORY, tags: [] });
    await screen.findByTestId('releases-empty');
    press(screen.getByTestId('change-originals'));
    await waitFor(() => expect(screen.getByTestId('releases-empty')).toHaveTextContent('This repository has no tags'));
    expect(screen.queryByTestId('briefing-status')).toBeNull();
  });

  it('5,000 tags: names arrive before any count, a release is chosen while counting, 40 rows at a time, and rest is still', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
    const { releases } = await openByRelease(LARGE_HISTORY, { holdWalks: true });
    const options = () => within(screen.getByTestId('release-list')).getAllByRole('option');
    await waitFor(() => expect(options()).toHaveLength(PAGE_ROWS + 1));
    expect(options()[1]).toHaveAccessibleName(/not counted yet$/);
    press(row('v49.97.0'));
    expect(row('v49.97.0')).toHaveAttribute('aria-selected', 'true');
    releases.probe.releaseWalks();
    await waitFor(() => expect(row('v49.97.0')).toHaveAccessibleName(/: 6 changes$/));
    await waitFor(() => expect(screen.getByTestId('release-heading')).toHaveTextContent('v49.97.0'));
    await waitFor(() => expect(screen.queryByText('Counting the changes in older releases…')).toBeNull());
    press(screen.getByRole('button', { name: `Show ${PAGE_ROWS} more` }));
    await waitFor(() => expect(options()).toHaveLength(PAGE_ROWS * 2 + 1));
    // The last part to arrive: it waits for Rust to say which concepts cite the changed files.
    await screen.findByTestId('change-digest');

    const before = releases.probe.calls.length;
    let mutations = 0;
    // The app's safety poll re-renders the page; only a changed value counts.
    const changed = (record: MutationRecord) => record.type !== 'attributes' || (record.oldValue ?? '') !== ((record.target as Element).getAttribute(record.attributeName!) ?? '');
    const observer = new MutationObserver(records => { mutations += records.filter(changed).length; });
    observer.observe(document.getElementById('main')!, { subtree: true, childList: true, attributes: true, attributeOldValue: true, characterData: true });
    await act(() => vi.advanceTimersByTimeAsync(REST_WINDOW_MS));
    observer.disconnect();
    expect(releases.probe.calls.length).toBe(before);
    expect(mutations).toBe(0);
  });
});
