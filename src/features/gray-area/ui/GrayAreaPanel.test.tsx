import { act } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import type { VaultDoc } from '@/entities/docs-vault';
import type { MapPanelProps, MapSeat } from '@/shared/lib/features/map-seat';
import { clearArrivalMemory, readArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';

import type { GrayAreaCandidate } from '../model/candidates';
import { checkMemoryKey, selectionMemoryKey } from '../model/check/forget';
import type { GrayAreaInspectorProps } from './GrayAreaInspector';

const { translate, told, review, vault, evidence } = vi.hoisted(() => ({
  translate: (key: string) => key,
  told: { props: null as unknown, draws: 0 },
  review: { busy: false, marks: {} as Record<string, unknown>, undoing: new Set<string>(), confirm: vi.fn() },
  vault: { handle: { path: '/fixture/vault' } as unknown, manifest: null as unknown, status: 'loaded' },
  evidence: { check: vi.fn(async () => true) },
}));
vi.mock('use-intl', async (importOriginal) => ({ ...(await importOriginal<typeof import('use-intl')>()), useTranslations: () => translate, useLocale: () => 'en' }));
vi.mock('@/entities/vault-session', () => ({ useReviewMark: () => review, useLocalVaultState: () => vault }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({ getTauriVaultRootPath: (handle: { path: string }) => handle.path }));
vi.mock('../model/tauri-gray-area', () => ({ checkGrayAreaEvidence: evidence.check }));
vi.mock('../model/investigation/use-investigation-history', () => ({ useInvestigationHistory: () => null }));
vi.mock('./GrayAreaInspector', () => ({ GrayAreaInspector: (props: unknown) => { told.props = props; told.draws += 1; return null; } }));

const { GrayAreaPanel } = await import('./GrayAreaPanel');
const { render } = await import('@testing-library/react');

function document(slug: string, frontmatter: VaultDoc['frontmatter']): VaultDoc {
  return { slug, path: `${slug}.md`, title: slug, frontmatter, tags: [], updatedAt: '2026-09-28', linksOut: [] };
}
const folder = {
  docs: [
    document('project', { kind: 'project', uid: 'project', domains: ['domain'] }),
    document('capabilities/a', { kind: 'capability', uid: 'a', domain: 'domain' }),
    document('capabilities/b', { kind: 'capability', uid: 'b', domain: 'domain' }),
  ],
};
vault.manifest = folder;
afterEach(() => { clearArrivalMemory(); vault.handle = { path: '/fixture/vault' }; vault.manifest = folder; vi.clearAllMocks(); });

function seat(agent: Partial<MapSeat['agent']> = {}): MapSeat {
  return {
    concepts: [], agent: { label: 'Claude', busy: false, run: null, openChat: vi.fn(), ask: vi.fn(), draft: vi.fn(), ...agent },
    close: vi.fn(), standsOnReturn: vi.fn(), show: vi.fn(), chooseAnother: vi.fn(), relate: vi.fn(), write: vi.fn(),
  };
}
function panel(map: MapSeat, over: Partial<MapPanelProps> = {}): ReactElement {
  return <GrayAreaPanel open opening={{ key: 'first', chosen: { documents: ['capabilities/a'], setName: null }, kept: null }} map={map} onExited={() => {}} {...over} />;
}
const inspector = () => told.props as GrayAreaInspectorProps;
const finding = { kind: 'changed-source', slug: 'capabilities/a', relatedSlug: null, path: ['capabilities/a'] } as unknown as GrayAreaCandidate;
const snapshot = {} as never;

it('checks the chosen concepts in their one project, over the folder already agreed to', () => {
  render(panel(seat(), { opening: { key: 'first', chosen: { documents: ['capabilities/b'], setName: null }, kept: '/src' } }));
  expect(inspector().selection).toMatchObject({ key: 'first', uids: ['b'], names: ['capabilities/b'], projectName: 'project', agreed: '/src' });
});

it('leads a draft with one short request, its evidence folded after it', () => {
  const draft = vi.fn();
  const map = seat({ draft });
  render(panel(map));
  act(() => inspector().onPrepare!('{"uid":"a"}', finding, snapshot, '/fixture/source', {} as never));
  expect(draft).toHaveBeenCalledExactlyOnceWith({ text: 'fixLine\n\nScope:\n\n{"uid":"a"}', label: 'capabilities/a', title: 'conversation', sourceRoot: '/fixture/source' });
  expect(map.close, 'the panel stands beside its draft').not.toHaveBeenCalled();
});

it('shows a person’s words for a question, and asks its evidence again before it goes', async () => {
  const ask = vi.fn<NonNullable<MapSeat['agent']['ask']>>();
  render(panel(seat({ ask })));
  act(() => inspector().onAnalyze!('text', finding, snapshot, '/src'));
  expect(ask.mock.calls[0]![0]).toMatchObject({ text: 'text', shown: 'askLine', label: 'capabilities/a', title: 'conversation', refused: 'continuation.refused', sourceRoot: '/src' });
  act(() => inspector().onAnalyze!('text', finding, snapshot, '/src', {} as never));
  expect(ask.mock.calls[1]![0].shown).toBe('fixLine');
  expect(inspector().asSent!('text', finding, false)).toBe('Ontology Atlas: `askLine`\n\ntext');
  const { stands } = ask.mock.calls[0]![0];
  expect(await stands()).toBe(true);
  evidence.check.mockResolvedValueOnce(false);
  expect(await stands()).toBe(false);
});

it('marks no document once another folder is open', () => {
  const map = seat();
  const { rerender } = render(panel(map));
  const { onStillRight } = inspector();
  vault.handle = { path: '/fixture/another' };
  rerender(panel(map, { open: false }));
  act(() => onStillRight('capabilities/a', 'a'));
  expect(review.confirm).not.toHaveBeenCalled();
});

it('counts a review no more once its Undo was pressed', () => {
  const mark = {};
  Object.assign(review, { marks: { 'capabilities/a': mark, 'capabilities/b': mark }, undoing: new Set(['capabilities/a']) });
  render(panel(seat()));
  expect(inspector().reviews).toEqual({ 'capabilities/b': mark });
  Object.assign(review, { marks: {}, undoing: new Set() });
});

it('shows a missing relation as the path between its two ends', () => {
  const map = seat();
  render(panel(map));
  act(() => inspector().onFocus({ ...finding, kind: 'missing-link', relatedSlug: 'capabilities/b' } as GrayAreaCandidate));
  expect(map.show).toHaveBeenCalledExactlyOnceWith(['capabilities/a', 'capabilities/b']);
});

it('keeps an opening while the map is away, forgets it once closed, and then draws nothing', () => {
  const map = seat();
  const away = render(panel(map));
  away.unmount();
  expect(readArrivalMemory(selectionMemoryKey({ key: 'first' }))).toMatchObject({ uids: ['a'] });
  const onExited = vi.fn();
  const back = render(panel(map, { onExited }));
  back.rerender(panel(map, { open: false, onExited }));
  expect(readArrivalMemory(selectionMemoryKey({ key: 'first' }))).toBeUndefined();
  expect(readArrivalMemory(checkMemoryKey({ key: 'first' }))).toBeUndefined();
  act(() => inspector().onExited!());
  expect(onExited).toHaveBeenCalledOnce();
  const { draws } = told;
  back.rerender(panel(map, { open: false, onExited }));
  expect(told.draws, 'nothing is drawn after it left').toBe(draws);
});
