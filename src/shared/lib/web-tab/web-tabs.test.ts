import { expect, it, vi } from 'vitest';

import type { PageState } from '@/shared/contract/web-pages';
import type { PagePlace } from '@/shared/contract/web-tab';

import type { WebTabLink } from './web-tab-link';
import { createWebTabs } from './web-tabs';

const AT: PagePlace = { x: 0, y: 0, width: 800, height: 600, radius: 0, holes: [] };
const STATE: PageState = { address: 'http://localhost:3000/', title: 'Shop', canGoBack: false, canGoForward: false, isLoading: false, hasKeyboard: false, trouble: null, refusedDownload: null };

function fake(opens: () => ReturnType<WebTabLink['open']> = async () => 7) {
  const link = { open: vi.fn<WebTabLink['open']>(opens), listen: vi.fn<WebTabLink['listen']>(), go: vi.fn(async () => null), step: vi.fn(), place: vi.fn(), focus: vi.fn(), picture: vi.fn(async () => null), close: vi.fn(), openInOwnBrowser: vi.fn() } satisfies WebTabLink;
  return { link, tabs: createWebTabs(link) };
}

it('holds the tabs of each place apart, and closing one brings its neighbour forward', async () => {
  const { link, tabs } = fake();
  tabs.add('task');
  tabs.add('task');
  tabs.add('other');
  const [first, second] = tabs.of('task').tabs;
  expect(tabs.of('task').shown).toBe(second!.id);
  expect(await tabs.go(second!.id, 'localhost:3000', AT)).toBe(true);
  tabs.close('task', second!.id);
  expect(link.close).toHaveBeenCalledExactlyOnceWith(7);
  expect(tabs.of('task').shown).toBe(first!.id);
  tabs.close('task', first!.id);
  expect(link.close, 'a tab without a page ends none').toHaveBeenCalledOnce();
  expect(tabs.places()).toEqual(['other']);
});

it('keeps what the page says of itself, also before the answer names the page', async () => {
  let answer: (page: number) => void = () => undefined;
  const { link, tabs } = fake(() => new Promise((resolve) => (answer = resolve)));
  tabs.add('task');
  const { id } = tabs.of('task').tabs[0]!;
  const opened = tabs.go(id, '3000', AT);
  const says = link.listen.mock.calls[0]![0];
  says(new Map([[3, STATE]]));
  expect(tabs.of('task').tabs[0]).toMatchObject({ page: null, isOpening: true });
  answer(3);
  await opened;
  expect(tabs.of('task').tabs[0]).toMatchObject({ page: 3, isOpening: false, state: { title: 'Shop' } });
  says(new Map([[3, { ...STATE, title: 'Cart' }]]));
  expect(tabs.of('task').tabs[0]).toMatchObject({ state: { title: 'Cart' } });
});

it('ends a page that came after its tab was closed', async () => {
  let answer: (page: number) => void = () => undefined;
  const { link, tabs } = fake(() => new Promise((resolve) => (answer = resolve)));
  tabs.add('task');
  const { id } = tabs.of('task').tabs[0]!;
  const opened = tabs.go(id, '3000', AT);
  tabs.closeAll('task');
  answer(9);
  expect(await opened).toBe(false);
  expect(link.close).toHaveBeenCalledExactlyOnceWith(9);
});

it('says why nothing opened, and that the person\'s own browser took it', async () => {
  const { link, tabs } = fake(async () => 'not-an-address');
  tabs.add('task');
  const { id } = tabs.of('task').tabs[0]!;
  await tabs.go(id, 'hello', AT);
  expect(tabs.of('task').tabs[0]).toMatchObject({ refused: 'not-an-address', page: null });
  link.open.mockResolvedValue(null);
  await tabs.go(id, 'example.com', AT);
  expect(tabs.of('task').tabs[0]).toMatchObject({ refused: null, wentOutside: true, page: null });
});

it('gives no keyboard to a page whose tab the person left before it opened', async () => {
  const { link, tabs } = fake();
  tabs.add('task');
  const { id } = tabs.of('task').tabs[0]!;
  const opened = tabs.go(id, '3000', AT);
  tabs.show('task', null);
  expect(await opened).toBe(true);
  tabs.focus(id);
  expect(link.focus).not.toHaveBeenCalled();
  tabs.show('task', id);
  tabs.focus(id);
  expect(link.focus).toHaveBeenCalledExactlyOnceWith(7);
});
