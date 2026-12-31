import { openChanges } from '@/tests/helpers/change-briefing-page-harness';
import { screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const bound = vi.hoisted(() => ({ isOfOpenRepository: true }));
vi.mock('@/features/harness-report', async (original) => ({
  ...(await original<object>()),
  useBoundCodeFolder: () => ({ root: '/sample/code', goneProject: null, unread: false, settled: true, ...bound }),
}));

it.each([true, false])('leads from an opened commit to the same one in Git where Git shows its repository, which is %s', async (isOfOpenRepository) => {
  bound.isOfOpenRepository = isOfOpenRepository;
  const listed = await openChanges({ mode: 'digest', address: '/en/changes/?view=merged' });
  await waitFor(() => expect(document.querySelector('[data-change-hash]')).not.toBeNull());
  const hash = document.querySelector<HTMLElement>('[data-change-hash]')!.dataset.changeHash!;
  listed.leave();
  await openChanges({ mode: 'digest', address: `/en/changes/?commit=${hash}` });
  await waitFor(() => expect(document.querySelector('[data-commit-reader]')).toBeVisible());
  const link = screen.queryByRole('link', { name: 'See this commit in Git' });
  expect(link?.getAttribute('href') ?? null).toBe(isOfOpenRepository ? `/en/git/?commit=${hash}` : null);
});
