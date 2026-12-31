import { act, renderHook } from '@testing-library/react';
import { useCallback, useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { TicketsOutsideScopeOutput } from '@/shared/contract/tickets';
import { clearArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { outsideAnswers } from '@/tests/e2e/tickets/outside-answers';
import { invokeOf } from '@/tests/helpers/fake-operations';

const window = vi.hoisted(() => ({ invoke: vi.fn(), map: { openId: 1, revision: 1, look: 0 }, stamp: 's1' }));
vi.mock('@tauri-apps/api/core', async (original) => ({ ...(await original<object>()), invoke: window.invoke, isTauri: () => true }));
vi.mock('@/entities/vault-session', () => ({ useAskedMap: () => window.map, useLocalVaultState: () => ({ status: 'ready' }) }));
vi.mock('@/features/harness-report', () => ({ useCodeRepository: (isAsked: boolean) => ({ root: isAsked ? '/shop' : null, goneProject: null, readAgain: () => {} }) }));
vi.mock('@/shared/lib/tickets/use-tickets-stamp', () => ({ useTicketsStamp: () => window.stamp }));
vi.mock('use-intl', async (original) => ({ ...(await original<object>()), useTranslations: () => (key: string) => key }));

import { DEFAULT_HOME_ROUTE_STATE, type HomeRouteState } from '../route-state/url-state';
import { useOutsideLens } from './use-outside-lens';

const CART = 'capabilities/cart>capabilities/stock-reservation';
const nodeByDocument = new Map(['cart', 'stock-reservation', 'checkout', 'coupon-redeem', 'refund'].map((slug) => [`capabilities/${slug}`, { id: `capability:${slug}`, name: slug }]));
const flushed = () => act(() => vi.advanceTimersByTimeAsync(0));

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(window, { map: { openId: 1, revision: 1, look: 0 }, stamp: 's1' });
  window.invoke.mockImplementation(invokeOf({ tickets_outside_scope: () => outsideAnswers(Date.now()).lines as TicketsOutsideScopeOutput }));
});
afterEach(() => {
  vi.useRealTimers();
  clearArrivalMemory();
});

function open(start: Partial<HomeRouteState> = {}) {
  return renderHook(() => {
    const [state, setState] = useState<HomeRouteState>({ ...DEFAULT_HOME_ROUTE_STATE, lens: 'outside', ...start });
    const setRouteState = useCallback((updater: Partial<HomeRouteState>) => setState((current) => ({ ...current, ...updater })), []);
    const lens = useOutsideLens({
      isOpen: state.lens === 'outside', close: () => {}, routeLine: state.lensLine, isPathShown: false, openConceptId: null, nodeByDocument,
      setRouteState,
      keysBlocked: { createNodeOpen: false, agentAwaitingDecision: false },
    });
    return { lens, state };
  });
}

it('knows a line the map kept from an answer before, and lets go of the row it lit', async () => {
  const { result, rerender } = open();
  await flushed();
  const kept = result.current.lens.onMap!.lines.find(({ number }) => number === 3)!;
  act(() => result.current.lens.onMap!.onPoint(kept));
  expect(result.current.lens.onMap!.sight.get().pointedOnMap).toBe(CART);

  window.stamp = 's2';
  rerender();
  await flushed();
  expect(result.current.lens.onMap!.lines).not.toContain(kept);
  expect(result.current.lens.onMap!.sight.get().pointedOnMap).toBeNull();
  act(() => result.current.lens.onMap!.onPoint(kept));
  expect(result.current.lens.onMap!.sight.get().pointedOnMap).toBe(CART);
  act(() => result.current.lens.onMap!.onPress(kept));
  expect(result.current.state.lensLine).toBe(CART);
});

it('gives the map a chosen line it cannot draw too, which is none of its lines', async () => {
  const { result } = open({ lensLine: 'src/orders/>src-api/routes/order-status/' });
  await flushed();
  const { chosen, lines } = result.current.lens.onMap!;
  expect(chosen).toMatchObject({ number: 2 });
  expect(lines.map(({ from }) => from)).not.toContain(chosen!.from);
});

it('hands the page the same lines while nothing changed, a chosen one too', async () => {
  const { result, rerender } = open({ lensLine: CART });
  await flushed();
  const { onMap, selectConcept } = result.current.lens;
  expect(onMap!.fit).toEqual(['capability:cart', 'capability:stock-reservation']);
  rerender();
  expect(result.current.lens.onMap).toBe(onMap);
  expect(result.current.lens.selectConcept).toBe(selectConcept);
});

it('draws nothing of the map before on another one, and leaves the line of its address', async () => {
  const first = open();
  await flushed();
  first.unmount();
  window.map = { openId: 2, revision: 1, look: 0 };
  window.invoke.mockImplementation(() => new Promise(() => {}));
  const { result } = open({ lensLine: 'capabilities/checkout>src/of-this-map/' });
  await flushed();
  expect(result.current.lens.panel!.stand.kind).toBe('reading');
  expect(result.current.lens.onMap).toBeNull();
  expect(result.current.state.lensLine).toBe('capabilities/checkout>src/of-this-map/');
});
