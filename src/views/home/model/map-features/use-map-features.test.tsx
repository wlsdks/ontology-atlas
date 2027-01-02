import { act, renderHook } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VaultDoc } from '@/entities/docs-vault';
import type { ChosenConcepts, MapPanelProps, PanelQuestion } from '@/shared/lib/features/map-seat';
import { clearArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { parseHomeRouteState, type HomeRouteState } from '../route-state/url-state';
import { useMapFeatures } from './use-map-features';

const { translate } = vi.hoisted(() => ({ translate: (key: string) => key }));
vi.mock('use-intl', async (importOriginal) => ({ ...(await importOriginal<typeof import('use-intl')>()), useTranslations: () => translate }));
vi.mock('@/features/listed', () => {
  const part = (id: string, offers: (chosen: ChosenConcepts) => boolean, lacks: (chosen: ChosenConcepts) => string | null = () => null) => ({ id, map: { action: { labelKey: `${id}.entry`, icons: {}, offers, lacks }, panel: () => Promise.resolve(() => null) } });
  return { FEATURES: [{ id: 'noSeat' }, part('deskLamp', () => true), part('setClock', ({ setName }) => setName !== null), part('tideTable', () => false, ({ documents }) => (documents.includes('capabilities/b') ? 'tideTable.lacks.moon' : null))] };
});
afterEach(clearArrivalMemory);
/** What the hook needs beside the choice on the map. */
const rest = { nodes: [], vaultPath: '/fixture/vault', setRouteState: () => {}, onOpen: () => {}, onWrite: () => {}, onAddRelation: () => {}, onOpenChat: () => {} };

function document(slug: string, frontmatter: VaultDoc['frontmatter']): VaultDoc {
  return { slug, path: `${slug}.md`, title: slug, frontmatter, tags: [], updatedAt: '2026-09-28', linksOut: [] };
}
const docs = [
  document('project', { kind: 'project', uid: 'project', domains: ['domain'] }),
  document('capabilities/a', { kind: 'capability', uid: 'a', domain: 'domain' }),
  document('capabilities/b', { kind: 'capability', uid: 'b', domain: 'domain' }),
];
type Hook = { result: { current: ReturnType<typeof useMapFeatures> } };
const panelsOf = ({ result }: Hook) => (result.current.panel as ReactElement<{ children: ReactElement<MapPanelProps & { id: string }>[] }>).props.children.map(({ props }) => props);
/** The panel in front. */
const panelOf = (hook: Hook) => panelsOf(hook).at(-1)!;
const press = (hook: Hook, id = 'deskLamp') => act(() => hook.result.current.actions.find((action) => action.id === id)!.onOpen());

type Context = { setId: string | null; members: ReadonlySet<string> | null; route?: HomeRouteState };
function setup(initial: Context) {
  let nextRoute: HomeRouteState | null = null;
  const hook = renderHook(({ setId, members, route }: Context) => useMapFeatures({
    ...rest, docs, selectedSlug: route?.selectedSlug ?? null, memberSlugs: members, memberSetName: setId, routeState: route ?? { ...parseHomeRouteState({}), constellationIntent: setId },
    setRouteState: updater => {
      const current = { ...parseHomeRouteState({}), constellationIntent: setId };
      nextRoute = typeof updater === 'function' ? updater(current) : { ...current, ...updater };
    },
  }), { initialProps: initial });
  press(hook);
  expect(hook.result.current.open).toBe(true);
  return { ...hook, nextRoute: () => nextRoute! };
}

it('keeps an action that lacks something in sight with its reason, and opens nothing on a press', () => {
  const hook = renderHook(() => useMapFeatures({ ...rest, docs, selectedSlug: 'capabilities/b', memberSlugs: null, memberSetName: null, routeState: parseHomeRouteState({}) }));
  expect(hook.result.current.actions.map(({ id, lacks }) => [id, lacks])).toEqual([['deskLamp', null], ['tideTable', 'tideTable.lacks.moon']]);
  press(hook, 'tideTable');
  expect(hook.result.current.open).toBe(false);
});

describe('how long a panel stands over what was chosen', () => {
  it.each(['switch', 'clear'] as const)('invalidates the previous Concept set on %s', change => {
    const hook = setup({ setId: 'set-a', members: new Set(['capabilities/a']) });
    expect(panelOf(hook).opening.chosen).toEqual({ documents: ['capabilities/a'], setName: 'set-a' });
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
    act(() => panelOf(hook).map.show(['capabilities/a', 'capabilities/b']));
    expect(hook.nextRoute()).toMatchObject({ pathSourceSlug: 'capabilities/a', pathTargetSlug: 'capabilities/b' });
    hook.rerender({ setId: 'set-a', members: new Set(['capabilities/a', 'capabilities/b']), route: hook.nextRoute() });
    expect(hook.result.current.open).toBe(true);
    hook.rerender({ setId: 'set-b', members: new Set(['capabilities/a', 'capabilities/b']) });
    expect(hook.result.current.open).toBe(false);
  });
});

it('offers nothing and mounts no panel until a concept or a concept set is chosen', () => {
  const hook = renderHook(() => useMapFeatures({ ...rest, docs, selectedSlug: null, memberSlugs: null, routeState: parseHomeRouteState({}) }));
  expect(hook.result.current.actions).toEqual([]);
  expect(hook.result.current.panel).toBeNull();
});

const one = { ...rest, docs, selectedSlug: 'capabilities/a', memberSlugs: null, routeState: parseHomeRouteState({}) };

it('draws only the actions whose feature offers itself for the choice', () => {
  const hook = renderHook(() => useMapFeatures(one));
  expect(hook.result.current.actions.map(({ id, testId, label }) => [id, testId, label])).toEqual([['deskLamp', 'desk-lamp', 'deskLamp.entry']]);
  const set = setup({ setId: 'set-a', members: new Set(['capabilities/a']) });
  expect(set.result.current.actions.map(({ id }) => id)).toEqual(['deskLamp', 'setClock']);
});

const question = { text: 'text', shown: 'line', label: 'a', title: 'Check · a', refused: 'It did not start.', about: 'finding', sourceRoot: '/src', record: null };
it('holds a sent question to its folder and what it rests on, not to the panel', async () => {
  const onAsk = vi.fn<(feature: string, question: PanelQuestion) => void>();
  const stands = vi.fn(async () => true);
  const hook = renderHook((props: Partial<typeof one>) => useMapFeatures({ ...one, ...props, runtime: { id: 'claude-acp', label: 'Claude' }, onAsk }), { initialProps: {} });
  press(hook);
  act(() => panelOf(hook).map.agent.ask!({ ...question, stands }));
  const [feature, asked] = onAsk.mock.calls[0]!;
  expect([feature, asked.shown]).toEqual(['deskLamp', 'line']);
  act(() => panelOf(hook).map.close());
  hook.rerender({ selectedSlug: 'capabilities/b' });
  expect(await asked.stands()).toBe(true);
  stands.mockResolvedValueOnce(false);
  expect(await asked.stands()).toBe(false);
  hook.rerender({ vaultPath: '/fixture/another' });
  expect(await asked.stands()).toBe(false);
});

it('tells a panel of its own question alone, and sends none while the conversation works', () => {
  const run = { about: 'finding', state: 'running', startedAt: 0, waiting: false, held: false, step: null, onStop: null } as const;
  const onAsk = vi.fn();
  const hook = renderHook(({ feature }) => useMapFeatures({ ...one, runtime: { id: 'claude-acp', label: 'Claude' }, busy: true, asked: { feature, run }, onAsk }), { initialProps: { feature: 'deskLamp' } });
  press(hook);
  expect(panelOf(hook).map.agent).toMatchObject({ run, busy: false });
  act(() => panelOf(hook).map.agent.ask!({ ...question, stands: async () => true }));
  expect(onAsk).not.toHaveBeenCalled();
  hook.rerender({ feature: 'setClock' });
  expect(panelOf(hook).map.agent).toMatchObject({ run: null, busy: true });
});

it.each([[false, false], [true, true]])('comes back to a panel that stands (%s), never to one that failed', (stands, isOpen) => {
  const first = renderHook(() => useMapFeatures(one));
  press(first);
  act(() => panelOf(first).map.standsOnReturn(stands));
  expect(first.result.current.open, 'the failure itself stays to be read').toBe(true);
  first.unmount();
  expect(renderHook(() => useMapFeatures(one)).result.current.open).toBe(isOpen);
});

it('goes on with the concept chosen for it, and closes for one picked on the map', () => {
  const at = (slug: string, scopeSearchOpen = false) => ({ selectedSlug: slug, scopeSearchOpen, routeState: { ...parseHomeRouteState({}), selectedSlug: slug } });
  const onChooseScope = vi.fn();
  const hook = renderHook((props: Partial<typeof one> & { scopeSearchOpen: boolean }) => useMapFeatures({ ...one, ...props, onChooseScope }), { initialProps: at('capabilities/a') });
  press(hook);
  const first = panelOf(hook).opening.key;
  act(() => panelOf(hook).map.chooseAnother('/src'));
  expect(onChooseScope).toHaveBeenCalledOnce();
  expect(hook.result.current.open, 'the panel waits under the search').toBe(true);
  act(() => hook.result.current.scopeChosen('capabilities/b'));
  hook.rerender(at('capabilities/b'));
  expect(hook.result.current.open).toBe(true);
  expect(panelOf(hook).opening).toMatchObject({ chosen: { documents: ['capabilities/b'], setName: null }, kept: '/src' });
  expect(panelOf(hook).opening.key).not.toBe(first);

  act(() => panelOf(hook).map.chooseAnother('/src'));
  hook.rerender(at('capabilities/b', true));
  hook.rerender(at('capabilities/b'));
  // A later search has nothing to do with the panel that was left.
  act(() => hook.result.current.scopeChosen('capabilities/a'));
  hook.rerender(at('capabilities/a'));
  expect(hook.result.current.open, 'the search was left without a choice').toBe(false);
});

it('stays open over a draft it puts in the chat', () => {
  const onDraft = vi.fn();
  const hook = renderHook(() => useMapFeatures({ ...one, onDraft }));
  press(hook);
  act(() => panelOf(hook).map.agent.draft!({ text: 'text', label: 'a', title: 'Check · a', sourceRoot: null }));
  expect(onDraft).toHaveBeenCalledOnce();
  expect(hook.result.current.open).toBe(true);
});

it('closes one feature\'s panel as another\'s opens, which keeps it mounted for its notices', () => {
  const onClosed = vi.fn();
  const set = { ...one, selectedSlug: null, memberSlugs: new Set(['capabilities/a']), memberSetName: 'set-a' };
  const hook = renderHook(() => useMapFeatures({ ...set, onClosed }));
  const button = globalThis.document.createElement('button');
  globalThis.document.body.append(button);
  button.focus();
  press(hook, 'deskLamp');
  const lamp = panelOf(hook).opening.key;
  press(hook, 'setClock');
  expect(panelsOf(hook).map(({ id, open }) => [id, open])).toEqual([['deskLamp', false], ['setClock', true]]);
  expect(panelsOf(hook)[0]!.opening.key, 'it closes as the opening it was').toBe(lamp);
  expect(onClosed, 'what the first one asked is put away with it').toHaveBeenCalledOnce();

  button.blur();
  act(() => { panelsOf(hook)[0]!.onExited(); panelsOf(hook)[0]!.map.close(); });
  expect(hook.result.current.open, 'one put away closes nothing').toBe(true);
  expect(button, 'the focus stays in the panel in front').not.toHaveFocus();
  act(() => panelOf(hook).map.close());
  act(() => panelOf(hook).onExited());
  expect(button).toHaveFocus();
  button.remove();
});
