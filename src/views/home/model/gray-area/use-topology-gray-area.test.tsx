import { act, renderHook } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VaultDoc } from '@/entities/docs-vault';
import type { GrayAreaCandidate, GrayAreaSelection } from '@/features/gray-area';
import { clearArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { parseHomeRouteState, type HomeRouteState } from '../route-state/url-state';
import { useTopologyGrayArea } from './use-topology-gray-area';

const { translate } = vi.hoisted(() => ({ translate: (key: string) => key }));
vi.mock('use-intl', async (importOriginal) => ({
  ...(await importOriginal<typeof import('use-intl')>()),
  useTranslations: () => translate,
  useLocale: () => 'en',
}));
const review = vi.hoisted(() => ({ busy: false, marks: {} as Record<string, unknown>, undoing: new Set<string>(), confirm: vi.fn() }));
vi.mock('@/features/vault-ontology', () => ({ useReviewMark: () => review }));
afterEach(clearArrivalMemory);
/** What the hook needs beside the choice on the map. */
const rest = { nodes: [], vaultPath: '/fixture/vault', setRouteState: () => {}, onOpen: () => {}, onEdit: () => {}, run: null, onOpenChat: () => {} };

function document(slug: string, frontmatter: VaultDoc['frontmatter']): VaultDoc {
  return { slug, path: `${slug}.md`, title: slug, frontmatter, tags: [], updatedAt: '2026-09-28', linksOut: [] };
}
const docs = [
  document('project', { kind: 'project', uid: 'project', domains: ['domain'] }),
  document('capabilities/a', { kind: 'capability', uid: 'a', domain: 'domain' }),
  document('capabilities/b', { kind: 'capability', uid: 'b', domain: 'domain' }),
];
type Context = { setId: string | null; members: ReadonlySet<string> | null; route?: HomeRouteState };
type Inspector = ReactElement<{ selection: GrayAreaSelection; onFocus: (candidate: GrayAreaCandidate) => void }>;
function setup(initial: Context) {
  let nextRoute: HomeRouteState | null = null;
  const hook = renderHook(({ setId, members, route }: Context) => useTopologyGrayArea({
    ...rest, docs, selectedSlug: route?.selectedSlug ?? null, memberSlugs: members, routeState: route ?? { ...parseHomeRouteState({}), constellationIntent: setId },
    setRouteState: updater => {
      const current = { ...parseHomeRouteState({}), constellationIntent: setId };
      nextRoute = typeof updater === 'function' ? updater(current) : { ...current, ...updater };
    },
    onPrepare: () => {},
  }), { initialProps: initial });
  act(() => hook.result.current.action?.onOpen());
  expect(hook.result.current.open).toBe(true);
  return { ...hook, nextRoute: () => nextRoute! };
}

describe('Gray Area inspection scope lifetime', () => {
  it.each(['switch', 'clear'] as const)('invalidates the previous Concept set on %s', change => {
    const hook = setup({ setId: 'set-a', members: new Set(['capabilities/a']) });
    expect((hook.result.current.inspector as Inspector).props.selection.uids).toEqual(['a']);
    hook.rerender(change === 'switch' ? { setId: 'set-b', members: new Set(['capabilities/b']) } : { setId: null, members: null });
    expect(hook.result.current.open).toBe(false);
  });
  it('invalidates changed membership even when the Concept set identity stays the same', () => {
    const hook = setup({ setId: 'set-a', members: new Set(['capabilities/a']) });
    hook.rerender({ setId: 'set-a', members: new Set(['capabilities/a', 'capabilities/b']) });
    expect(hook.result.current.open).toBe(false);
  });
  it('keeps an equivalent membership order and its own map comparison open', () => {
    const hook = setup({ setId: 'set-a', members: new Set(['capabilities/a', 'capabilities/b']) });
    hook.rerender({ setId: 'set-a', members: new Set(['capabilities/b', 'capabilities/a']) });
    expect(hook.result.current.open).toBe(true);
    const candidate = { kind: 'missing-link', slug: 'capabilities/a', relatedSlug: 'capabilities/b', path: ['capabilities/a'] } as GrayAreaCandidate;
    act(() => (hook.result.current.inspector as Inspector).props.onFocus(candidate));
    hook.rerender({ setId: 'set-a', members: new Set(['capabilities/a', 'capabilities/b']), route: hook.nextRoute() });
    expect(hook.result.current.open).toBe(true);
    hook.rerender({ setId: 'set-b', members: new Set(['capabilities/a', 'capabilities/b']) });
    expect(hook.result.current.open).toBe(false);
  });
});

it('offers no check until a concept or a concept set is chosen', () => {
  const hook = renderHook(() => useTopologyGrayArea({ ...rest, docs, selectedSlug: null, memberSlugs: null, routeState: parseHomeRouteState({}) }));
  expect(hook.result.current.action).toBeUndefined();
  expect(hook.result.current.inspector).toBeNull();
});

const evidence = vi.hoisted(() => ({ check: vi.fn(async () => true) }));
vi.mock('@/shared/lib/project-source/tauri-gray-area', () => ({ checkGrayAreaEvidence: evidence.check }));

const one = { ...rest, docs, selectedSlug: 'capabilities/a', memberSlugs: null, routeState: parseHomeRouteState({}) };

type Preparing = ReactElement<{ onPrepare: (text: string, candidate: GrayAreaCandidate, snapshot: unknown, sourceRoot: string, answer?: unknown) => void }>;
it('leads a draft with one short request, its evidence folded after it, and keeps the panel open', () => {
  const prepare = vi.fn();
  const hook = renderHook(() => useTopologyGrayArea({ ...one, onPrepare: prepare }));
  act(() => hook.result.current.action?.onOpen());
  const snapshot = { snapshotId: 'current-evidence' };
  act(() => (hook.result.current.inspector as Preparing).props.onPrepare('{"uid":"a"}', { slug: 'capabilities/a', relatedSlug: null } as GrayAreaCandidate, snapshot, '/fixture/source', {}));
  expect(prepare).toHaveBeenCalledExactlyOnceWith('fixLine\n\nScope:\n\n{"uid":"a"}', 'capabilities/a', { snapshot, projectUid: 'project', sourceRoot: '/fixture/source' });
  expect(hook.result.current.open).toBe(true);
});

type Asking = ReactElement<{ onAnalyze: (text: string, candidate: GrayAreaCandidate, snapshot: unknown, sourceRoot: string, answer?: unknown) => void; asSent: (text: string, candidate: GrayAreaCandidate, asksFix: boolean) => string; onClose: () => void; onStillRight: (slug: string, name: string) => void }>;
it('holds a sent question to its folder and its evidence, not to the panel', async () => {
  const onAnalyze = vi.fn();
  const hook = renderHook((props: Partial<typeof one>) => useTopologyGrayArea({ ...one, ...props, runtime: { id: 'claude-acp', label: 'Claude' }, onAnalyze }), { initialProps: {} });
  act(() => hook.result.current.action?.onOpen());
  const inspector = () => (hook.result.current.inspector as Asking).props;
  act(() => inspector().onAnalyze('text', { kind: 'changed-source', slug: 'capabilities/a', relatedSlug: null } as GrayAreaCandidate, {}, '/src'));
  const { guard, shown } = onAnalyze.mock.calls[0]![0];
  expect(shown, 'the conversation shows a person’s words, not the evidence').toBe('askLine');
  act(() => inspector().onAnalyze('text', { kind: 'changed-source', slug: 'capabilities/a', relatedSlug: null } as GrayAreaCandidate, {}, '/src', {}));
  expect(onAnalyze.mock.calls[1]![0]).toMatchObject({ shown: 'fixLine', label: 'capabilities/a', answer: {} });
  expect(inspector().asSent('text', { slug: 'capabilities/a', relatedSlug: null } as GrayAreaCandidate, false)).toBe('Ontology Atlas: `askLine`\n\ntext');
  act(() => inspector().onClose());
  hook.rerender({ selectedSlug: 'capabilities/b' });
  expect(await guard.revalidate()).toBe(true);
  evidence.check.mockResolvedValueOnce(false);
  expect(await guard.revalidate()).toBe(false);
  hook.rerender({ vaultPath: '/fixture/another' });
  expect(await guard.revalidate()).toBe(false);
});

type Standing = ReactElement<{ selection: GrayAreaSelection; onStands: (stands: boolean) => void; onNarrowScope: (agreed: string | null) => void }>;
it.each([[false, false], [true, true]])('comes back to a check that stands (%s), never to one that failed', (stands, isOpen) => {
  const first = renderHook(() => useTopologyGrayArea(one));
  act(() => first.result.current.action?.onOpen());
  act(() => (first.result.current.inspector as Standing).props.onStands(stands));
  expect(first.result.current.open, 'the failure itself stays to be read').toBe(true);
  first.unmount();
  expect(renderHook(() => useTopologyGrayArea(one)).result.current.open).toBe(isOpen);
});

it('goes on with the concept chosen for it, and closes for one picked on the map', () => {
  const at = (slug: string, scopeSearchOpen = false) => ({ selectedSlug: slug, scopeSearchOpen, routeState: { ...parseHomeRouteState({}), selectedSlug: slug } });
  const onChooseScope = vi.fn();
  const hook = renderHook((props: Partial<typeof one> & { scopeSearchOpen: boolean }) => useTopologyGrayArea({ ...one, ...props, onChooseScope }), { initialProps: at('capabilities/a') });
  act(() => hook.result.current.action?.onOpen());
  const inspector = () => (hook.result.current.inspector as Standing).props;
  const first = inspector().selection.key;
  act(() => inspector().onNarrowScope('/src'));
  expect(onChooseScope).toHaveBeenCalledOnce();
  expect(hook.result.current.open, 'the check waits under the search').toBe(true);
  act(() => hook.result.current.scopeChosen('capabilities/b'));
  hook.rerender(at('capabilities/b'));
  expect(hook.result.current.open).toBe(true);
  expect(inspector().selection).toMatchObject({ uids: ['b'], names: ['capabilities/b'], projectName: 'project', agreed: '/src' });
  expect(inspector().selection.key).not.toBe(first);

  act(() => inspector().onNarrowScope('/src'));
  hook.rerender(at('capabilities/b', true));
  hook.rerender(at('capabilities/b'));
  // A later search has nothing to do with the check that was left.
  act(() => hook.result.current.scopeChosen('capabilities/a'));
  hook.rerender(at('capabilities/a'));
  expect(hook.result.current.open, 'the search was left without a choice').toBe(false);
});

it('marks no document once another folder is open', () => {
  const hook = renderHook((props: Partial<typeof one>) => useTopologyGrayArea({ ...one, ...props }), { initialProps: {} });
  act(() => hook.result.current.action?.onOpen());
  const { onStillRight } = (hook.result.current.inspector as Asking).props;
  hook.rerender({ vaultPath: '/fixture/another' });
  act(() => onStillRight('capabilities/a', 'a'));
  expect(review.confirm).not.toHaveBeenCalled();
});

it('counts a review no more once its Undo was pressed', () => {
  const mark = {};
  Object.assign(review, { marks: { 'capabilities/a': mark, 'capabilities/b': mark }, undoing: new Set(['capabilities/a']) });
  const hook = renderHook(() => useTopologyGrayArea(one));
  act(() => hook.result.current.action?.onOpen());
  expect((hook.result.current.inspector as ReactElement<{ reviews: unknown }>).props.reviews).toEqual({ 'capabilities/b': mark });
  Object.assign(review, { marks: {}, undoing: new Set() });
});
