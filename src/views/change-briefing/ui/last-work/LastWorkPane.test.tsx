import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';
import en from '../../../../../messages/en.json';

vi.mock('@/shared/ui/routing/link', () => ({ Link: ({ children }: { children: string }) => <a href="#place">{children}</a> }));
import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';
import { LocalVaultProvider } from '@/entities/vault-session';
import { buildRecheck } from '../../model/recheck';
import type { WorkFile } from '../../model/last-work';
import type { ScopedPress } from '../../model/recheck-desk';
import { triageRecheck } from '../../model/recheck-triage';
import type { RecheckBoard } from '../../model/use-recheck-board';
import { LastWorkPane } from './LastWorkPane';

const nodes = [{ id: 'capability:refund', title: 'Refund', kind: 'capability', projectIds: [], evidenceIds: ['capabilities/refund'] }] as unknown as KnowledgeGraphNode[];
const row = { reason: 'stale', nodeId: 'capability:refund', docSlug: 'capabilities/refund', name: 'Refund' };
const settled = { scope: 'row:capability:refund', names: ['Refund'], rows: [{}], listed: [row], rewritten: [], diskDiffers: [], alsoCommitted: [], place: { groupKey: 'g', tier: 'first', title: 'A change', meta: '' } } as unknown as ScopedPress;

const pane = (board: RecheckBoard, file: Partial<WorkFile> = {}) => render(<IntlProvider locale="en" messages={en} timeZone="UTC"><LocalVaultProvider>
  <LastWorkPane file={{ path: 'src/refund.ts', lines: null, concepts: ['capability:refund'], hint: null, ...file }} nameOf={() => 'Refund'} notLookedAt={false} nodes={new Map(nodes.map((node) => [node.id, node]))} board={board} />
</LocalVaultProvider></IntlProvider>);

it('says that a press beside one work confirms every change since the last check, and tells no change as its cause', () => {
  const recheck = buildRecheck({ locale: 'en', nodes, reviewRows: [], stalePaths: new Map([['capability:refund', { path: 'src/refund.ts', gone: false, changedAt: '2026-12-01T00:00:00Z', documentChangedAt: null, commit: 'c1', source: { root: '/code', connected: false, reached: true, cited: true }, docSlug: 'capabilities/refund' }]]) });
  pane({ triage: triageRecheck(recheck, new Map(), 'en'), presses: {}, busy: new Set(), awaiting: new Set(), notices: {}, areaOf: () => null, uncheckOf: () => null, canWrite: true, hold: null, uncommitted: new Set(), steady: true } as unknown as RecheckBoard);
  expect(screen.getByRole('button', { name: /still right/ })).toBeEnabled();
  expect(screen.getByText('Confirms every code change since this document was last checked, not only this work. Adds one line to the document and commits it.')).toBeVisible();
  expect(screen.queryByTestId('recheck-pane-path')).toBeNull();
});

it('says which document names a file that no concept cites by path', () => {
  pane({} as RecheckBoard, { concepts: [], hint: { kind: 'text', concepts: ['capability:refund'] } });
  expect(screen.getByText('No concept cites this file by its path. The document of Refund names it in its text.')).toBeVisible();
});

it.each([
  ['src/pay', 'No concept cites this file. The nearest code on the map is that of Refund in src/pay, which may be unrelated.'],
  ['', 'No concept cites this file. The nearest code on the map is that of Refund at the top of the folder, which may be unrelated.'],
])('says that the nearest concept, by the folder "%s", may be unrelated', (folder, words) => {
  pane({} as RecheckBoard, { concepts: [], hint: { kind: 'near', concept: 'capability:refund', folder } });
  expect(screen.getByText(words)).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Refund' })).toBeNull();
});

it('takes back a Still true pressed here from here, once the concept has left the list below', () => {
  const undo = vi.fn();
  const recheck = buildRecheck({ locale: 'en', nodes, reviewRows: [], stalePaths: new Map() });
  const board = { triage: triageRecheck(recheck, new Map(), 'en'), presses: { p1: settled }, busy: new Set(), notices: {}, undo } as unknown as RecheckBoard;
  pane(board);
  expect(screen.getByRole('heading', { name: 'Refund' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(undo).toHaveBeenCalledWith('p1');
});
