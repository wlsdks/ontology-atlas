import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { expect, it, vi } from 'vitest';
import type { BriefingCommit, ChangeBriefing } from '@/shared/lib/git/tauri-change-briefing';

vi.mock('use-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }));
import { CommitInventory } from './CommitInventory';

const data: ChangeBriefing = { status: 'measured', sourceRoot: '/source', head: 'head', line: null, snapshot: 'period', base: null, tip: 'tip', netPaths: [], limit: 10, partialReasons: [], commits: [
  { hash: 'a'.repeat(40), subject: 'First commit', message: 'first original', messageComplete: true, committedAt: '2026-01-01T00:00:00Z', paths: [] },
  { hash: 'b'.repeat(40), subject: 'Incomplete commit', message: 'truncated', messageComplete: false, committedAt: '2026-01-02T00:00:00Z', paths: [] },
] };

const draw = (opened: BriefingCommit | null = null, over: Partial<ComponentProps<typeof CommitInventory>> = {}) => (
  <CommitInventory data={data} opened={opened} onOpen={vi.fn()} onBack={vi.fn()} onFiles={vi.fn()} onExplain={vi.fn()} opensGit={false} backLabel="back" {...over} />
);

it('draws the opened commit alone, and hands every press to the page', () => {
  const page = { onOpen: vi.fn(), onBack: vi.fn(), onFiles: vi.fn() };
  const view = render(draw(null, page));
  fireEvent.click(screen.getByRole('button', { name: /First commit/ }));
  expect(page.onOpen).toHaveBeenCalledWith(data.commits[0]);
  view.rerender(draw(data.commits[0], page));
  expect(screen.getByText('first original')).toBeVisible();
  expect(screen.queryByRole('button', { name: /Incomplete commit/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'filesFromCommit' }));
  fireEvent.click(screen.getByRole('button', { name: 'back' }));
  expect([page.onFiles, page.onBack].map((press) => press.mock.calls.length)).toEqual([1, 1]);
});

it('keeps the list as long as it was drawn while a commit is open', () => {
  const commits = Array.from({ length: 50 }, (_, at) => ({ ...data.commits[0]!, hash: String(at).padStart(40, '0'), subject: `Commit ${at}` }));
  const long = { data: { ...data, commits } };
  const view = render(draw(null, long));
  fireEvent.click(screen.getByRole('button', { name: 'moreCommits' }));
  expect(screen.getByRole('button', { name: /Commit 49/ })).toBeVisible();
  view.rerender(draw(commits[49], long));
  view.rerender(draw(null, long));
  expect(screen.getByRole('button', { name: /Commit 49/ })).toBeVisible();
});

it('does not show an incomplete commit body as the complete author original', () => {
  render(draw(data.commits[1]));
  expect(screen.getByText('sourceUnavailableInline')).toBeVisible();
  expect(screen.queryByText('truncated')).toBeNull();
});

it('offers no explanation of a period without commits', () => {
  render(draw(null, { data: { ...data, snapshot: 'next', commits: [] } }));
  expect(screen.queryByRole('button', { name: 'commitPrepare' })).toBeNull();
});
