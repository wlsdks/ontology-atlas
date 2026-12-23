import { openChanges, press } from '@/tests/helpers/change-briefing-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

/*
 * Review's title bar reads as a breadcrumb: folder / Review / repository. The repository name is
 * the bar's meta, a button that chooses the repository; the slash before it is drawn, not read.
 * Its ink and baseline are a rendered fact (`pnpm ui:look`).
 */
describe('Review title bar on Merged', () => {
  it('separates the title from the repository name with a slash a screen reader skips', async () => {
    const picks: unknown[] = [];
    await openChanges({
      wrap: (invoke) => async (command, args) => {
        if (command === 'pick_source_directory') {
          picks.push(args);
          return null;
        }
        return invoke(command, args);
      },
    });
    fireEvent.click(await screen.findByTestId('changes-tab-merged'));
    const repository = await screen.findByRole('button', { name: /Change repository$/ });
    const meta = repository.closest<HTMLElement>('[data-page-header-meta]')!;
    const slash = within(meta).getByText('/');
    expect(slash).toHaveAttribute('aria-hidden');
    expect(slash.compareDocumentPosition(repository) & Node.DOCUMENT_POSITION_FOLLOWING, 'the slash stands before the name').toBeTruthy();
    expect(meta.textContent).toBe(`/${repository.textContent}`);

    press(repository);
    await waitFor(() => expect(picks).toHaveLength(1));

    // To recheck names no repository, so its bar ends at the title.
    fireEvent.click(screen.getByTestId('changes-tab-recheck'));
    expect(document.querySelector('[data-page-header-meta]')).toBeNull();
  });

  it("never repeats the open folder's name: a repository called the same offers only the change", async () => {
    await openChanges({ vault: { handle: { kind: 'directory', name: 'storefront', rootPath: '/source/storefront' } as unknown as FileSystemDirectoryHandle } });
    fireEvent.click(await screen.findByTestId('changes-tab-merged'));
    const change = await screen.findByRole('button', { name: 'storefront, Change repository' });
    expect(change).toHaveTextContent(/^Change repository$/);
    expect(change.closest('[data-page-header-meta]')).toHaveTextContent(/^Change repository$/);
  });

  it('draws no slash after the title when the folder has no repository', async () => {
    const empty = { sourceRoot: '', snapshot: '', head: '', line: null, base: null, tip: null, commits: [], netPaths: null, limit: 2000, partialReasons: [] };
    await openChanges({
      wrap: (invoke) => async (command, args) => {
        if (command.startsWith('git_change_')) return { ...empty, status: 'no-source', tags: [], unreadableNames: 0, walkStep: 0, walkLimit: 0 };
        if (command === 'git_enclosing_repository') return { root: null, untrackedProject: null };
        return invoke(command, args);
      },
    });
    fireEvent.click(await screen.findByTestId('changes-tab-merged'));
    await screen.findByTestId('briefing-stage');
    expect(document.querySelector('[data-page-header-meta]')).toBeNull();
  });
});
