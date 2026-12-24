import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';
import en from '../../../../../messages/en.json';

vi.mock('@/shared/ui/routing/link', () => ({ Link: ({ children }: { children: string }) => <a href="#place">{children}</a> }));
import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';
import { LocalVaultProvider } from '@/entities/vault-session';
import type { WorkFile } from '../../model/last-work';
import { LastWorkPane } from './LastWorkPane';

const node = { id: 'capability:refund', title: 'Refund', kind: 'capability', projectIds: [], evidenceIds: ['capabilities/refund'] } as unknown as KnowledgeGraphNode;
const pane = (asked: string[], onReview = vi.fn(), file: Partial<WorkFile> = {}) => {
  render(<IntlProvider locale="en" messages={en} timeZone="UTC"><LocalVaultProvider>
    <LastWorkPane file={{ path: 'src/refund.ts', lines: null, concepts: ['capability:refund'], hint: null, ...file }} nameOf={() => 'Refund'} notLookedAt={false} nodes={new Map([[node.id, node]])} asked={new Set(asked)} onReview={onReview} />
  </LocalVaultProvider></IntlProvider>);
  return onReview;
};

it('says which document names a file that no concept cites by path', () => {
  pane([], vi.fn(), { concepts: [], hint: { kind: 'text', concepts: ['capability:refund'] } });
  expect(screen.getByText('No concept cites this file by its path. The document of Refund names it in its text.')).toBeVisible();
});

it.each([
  ['src/pay', 'No concept cites this file. The nearest code on the map is that of Refund in src/pay, which may be unrelated.'],
  ['', 'No concept cites this file. The nearest code on the map is that of Refund at the top of the folder, which may be unrelated.'],
])('says that the nearest concept, by the folder "%s", may be unrelated', (folder, words) => {
  pane([], vi.fn(), { concepts: [], hint: { kind: 'near', concept: 'capability:refund', folder } });
  expect(screen.getByText(words)).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Refund' })).toBeNull();
});

it('leads from a concept the last work touched to the question about it', () => {
  const onReview = pane(['capability:refund']);
  expect(screen.getByRole('heading', { name: 'Refund' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Check this description' }));
  expect(onReview).toHaveBeenCalledWith('capability:refund');
});

it('offers no question where none is waiting', () => {
  pane([]);
  expect(screen.getByRole('heading', { name: 'Refund' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Check this description' })).toBeNull();
});
