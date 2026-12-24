import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';
import en from '../../../../../messages/en.json';

vi.mock('@/shared/ui/routing/link', () => ({ Link: ({ children }: { children: string }) => <a href="#place">{children}</a> }));
import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';
import { LocalVaultProvider } from '@/entities/vault-session';
import { LastWorkPane } from './LastWorkPane';

const node = { id: 'capability:refund', title: 'Refund', kind: 'capability', projectIds: [], evidenceIds: ['capabilities/refund'] } as unknown as KnowledgeGraphNode;
const pane = (asked: string[], onReview = vi.fn()) => {
  render(<IntlProvider locale="en" messages={en} timeZone="UTC"><LocalVaultProvider>
    <LastWorkPane file={{ path: 'src/refund.ts', lines: null, concepts: ['capability:refund'] }} nodes={new Map([[node.id, node]])} asked={new Set(asked)} onReview={onReview} />
  </LocalVaultProvider></IntlProvider>);
  return onReview;
};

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
