import { openChanges } from '@/tests/helpers/change-briefing-page-harness';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ComponentProps } from 'react';

import type { ChangeBriefingPage } from '@/views/change-briefing';

/*
 * Review's three tabs on a folder whose project names no repository: To review and Unverified read
 * the folder, so only Merged asks for one. The Unverified screen itself is proven beside it
 * (`src/views/unknowns/`); here it is a stand-in that shows what the page hands it.
 */
const UNVERIFIED: ComponentProps<typeof ChangeBriefingPage>['unverified'] = {
  count: 144,
  render: (frame) => <section data-testid="unverified-stand-in" hidden={frame.hidden}>{frame.title}{frame.tabs}</section>,
};

const empty = { sourceRoot: '', snapshot: '', head: '', line: null, base: null, tip: null, commits: [], netPaths: null, limit: 2000, partialReasons: [] };

async function openWithoutRepository(unverified = UNVERIFIED) {
  await openChanges({
    unverified,
    wrap: (invoke) => async (command, args) => {
      if (command.startsWith('git_change_')) return { ...empty, status: 'no-source', tags: [], unreadableNames: 0, walkStep: 0, walkLimit: 0 };
      if (command === 'git_enclosing_repository') return { root: null, untrackedProject: null };
      return invoke(command, args);
    },
  });
}

describe('Review with a folder and no repository', () => {
  it('draws To review, Unverified with its count, and Merged, and keeps Unverified mounted behind another tab', async () => {
    await openWithoutRepository();
    const tabs = await screen.findAllByRole('tab');
    expect(tabs.map((tab) => tab.dataset.testid)).toEqual(['changes-tab-recheck', 'changes-tab-unverified', 'changes-tab-merged']);
    expect(screen.getByTestId('changes-tab-unverified')).toHaveTextContent('Unverified · 144');
    expect(screen.queryByTestId('unverified-stand-in')).toBeNull();

    fireEvent.click(screen.getByTestId('changes-tab-unverified'));
    const tab = await screen.findByTestId('unverified-stand-in');
    expect(tab).toBeVisible();
    expect(tab).toHaveTextContent('Review');
    expect(screen.getByTestId('changes-tab-unverified')).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(screen.getByTestId('changes-tab-merged'));
    expect(screen.getByTestId('unverified-stand-in')).not.toBeVisible();
    expect(screen.getByTestId('changes-tab-merged')).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps keyboard focus on the chosen tab into and out of Unverified, whose title bar draws its own tab strip', async () => {
    await openWithoutRepository();
    const recheck = await screen.findByTestId('changes-tab-recheck');
    recheck.focus();
    fireEvent.keyDown(recheck, { key: 'ArrowRight' });
    await screen.findByTestId('unverified-stand-in');
    expect(screen.getByTestId('changes-tab-unverified')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('changes-tab-unverified')).toHaveFocus();

    fireEvent.keyDown(screen.getByTestId('changes-tab-unverified'), { key: 'ArrowRight' });
    expect(screen.getByTestId('changes-tab-merged')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('changes-tab-merged')).toHaveFocus();
  });

  it('names Unverified without a number while its lines are still being counted', async () => {
    await openWithoutRepository({ ...UNVERIFIED, count: null });
    expect(await screen.findByTestId('changes-tab-unverified')).toHaveTextContent(/^Unverified$/);
  });
});
