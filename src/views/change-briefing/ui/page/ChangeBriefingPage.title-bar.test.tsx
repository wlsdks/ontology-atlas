import { openChanges, press } from '@/tests/helpers/change-briefing-page-harness';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

/*
 * Review's title bar names the page, the folder and then the repository. The repository name is the
 * bar's meta, a button that chooses the repository. Its ink is a rendered fact (`pnpm ui:look`).
 */
describe('Review title bar on Merged', () => {
  it('names the repository after the page, and a press on the name chooses another', async () => {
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
    expect(meta.textContent).toBe(repository.textContent);

    press(repository);
    await waitFor(() => expect(picks).toHaveLength(1));

    // To recheck names no repository, so its bar ends at the title.
    fireEvent.click(screen.getByTestId('changes-tab-recheck'));
    expect(document.querySelector('[data-page-header-meta]')).toBeNull();
  });

  it("never repeats the open folder's name: a repository called the same offers only the change", async () => {
    await openChanges({ vault: { handle: { kind: 'directory', name: 'repository', rootPath: '/repository' } as unknown as FileSystemDirectoryHandle } });
    fireEvent.click(await screen.findByTestId('changes-tab-merged'));
    const change = await screen.findByRole('button', { name: 'repository, Change repository' });
    expect(change).toHaveTextContent(/^Change repository$/);
    expect(change.closest('[data-page-header-meta]')).toHaveTextContent(/^Change repository$/);
  });

  it('says nothing after the folder when the folder has no repository', async () => {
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
