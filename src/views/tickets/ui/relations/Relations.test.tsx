import { useState } from 'react';
import { IntlProvider } from 'use-intl';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PersonLine, TicketsOutsideScopeOutput, TicketsOverTimeOutput } from '@/shared/contract/tickets';
import { clearArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { ticketsSearch } from '@/shared/lib/navigation/screen-searches';
import type { OverTimeTold } from '@/shared/lib/tickets/use-tickets-over-time';
import { answerOfLine, outsideAnswers, WEAKER } from '@/tests/e2e/tickets/outside-answers';
import { invokeOf } from '@/tests/helpers/fake-operations';
import { renderScreenInRouter } from '@/tests/helpers/app-router';
import { FixedLocalVault, type FixedVault } from '@/tests/helpers/fixed-local-vault';

import en from '../../../../../messages/en.json';
import type { TicketsRead } from '../../model/use-is-there';
import { useTicketWords } from '../use-ticket-words';
import { Relations } from './Relations';

/** The panel beside the picture: its lists, and a line or a label opened in it. A page here has no width, so the picture itself is not drawn. */

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', async (original) => ({ ...(await original<object>()), invoke, isTauri: () => true }));

const NOW = Date.parse('2026-12-31T09:00:00.000Z');
const answers = outsideAnswers(NOW);
const VAULT = { manifest: { docs: [['checkout', 'Checkout'], ['cart', 'Cart'], ['stock-reservation', 'Stock reservation'], ['coupon-redeem', 'Coupon redeem'], ['faq', 'FAQ']].map(([slug, title]) => ({ slug: `capabilities/${slug}`, title, frontmatter: {} })) } } as unknown as FixedVault;
const KEEPS = { groups: [{ about: 'Windows', tickets: 3, lines: [] }] };
const LIST: Extract<TicketsRead, { kind: 'read' }> = { kind: 'read', rows: [], keeps: KEEPS, withoutTicket: [], older: 0, isStillReading: false, map: 'read', stamp: 's1' };
const CART_TO_STOCK = 'capabilities/cart>capabilities/stock-reservation';
const onOpen = vi.fn();
const onMap = vi.fn();
const asked = vi.fn();
beforeEach(() => {
  clearArrivalMemory();
  for (const each of [onOpen, onMap, asked]) each.mockReset();
});

const setStamp: { now: (stamp: string) => void } = { now: () => {} };
const onShow: { now: (opened: object) => void } = { now: () => {} };
/** The router is there only after the first drawing. */
const showNow = (opened: object) => onShow.now(opened);

function Tab({ search }: { search: ReturnType<typeof ticketsSearch> }) {
  const words = useTicketWords(NOW);
  const [stamp, now] = useState('s1');
  Object.assign(setStamp, { now });
  return <Relations root="/shop" map={{ openId: 1, revision: 1, look: 0 }} list={{ ...LIST, stamp }} nowMs={NOW} asked={search} words={words} unread={(why) => <p>{`unread ${why}`}</p>} onShow={showNow} onOpen={onOpen} onMade={() => {}} onMap={onMap} />;
}

const overTime = (lines: PersonLine[], patch: Partial<OverTimeTold>): TicketsOverTimeOutput => ({ kind: 'told', tickets: [], rewrites: [], others: [], hasOlder: false, reading: 0, days: [], forPerson: { count: lines.length, lines }, isStillReading: false, isGitUnread: false, laterNotAsked: 0, ...patch });
const answering = (outside: TicketsOutsideScopeOutput, lines: PersonLine[] = [], patch: Partial<OverTimeTold> = {}) =>
  invoke.mockImplementation(invokeOf({
    tickets_outside_scope: () => {
      asked();
      return outside;
    },
    tickets_of_line: (input) => answerOfLine(NOW, outside, input),
    tickets_over_time: () => overTime(lines, patch),
  }, () => Promise.resolve(null)));

async function show(outside: TicketsOutsideScopeOutput, opened: { line?: string; about?: string } = {}, lines: PersonLine[] = [], patch: Partial<OverTimeTold> = {}) {
  answering(outside, lines, patch);
  window.history.replaceState({}, '', `/en/tickets/?${new URLSearchParams(opened)}`);
  const view = await renderScreenInRouter((search) => (
    <IntlProvider locale="en" messages={en} timeZone="UTC"><FixedLocalVault vault={VAULT}><Tab search={search} /></FixedLocalVault></IntlProvider>
  ), { validateSearch: ticketsSearch });
  onShow.now = (next) => void view.router.navigate({ to: '/en/tickets/', search: next, replace: true } as never);
  await screen.findByTestId('tickets-relations');
  return view;
}
const panel = () => screen.getByTestId('tickets-relations-panel');
const press = () => screen.getByTestId('tickets-for-person');
const rows = (of: string) => within(screen.getByTestId(of)).getAllByRole('button').filter((button) => button.hasAttribute('data-relation')).map((button) => button.getAttribute('aria-label'));
const third = () => screen.getByRole('button', { name: /^3\. 49 of the 62/ });
async function openLists() {
  fireEvent.click(await screen.findByTestId('tickets-for-person'));
  await screen.findByTestId('tickets-relations-lines');
}

it('asks where tickets left their scope only once the lists are open', async () => {
  await show(answers.lines);
  await waitFor(() => expect(press()).toBeTruthy());
  expect(asked).not.toHaveBeenCalled();
  await openLists();
  expect(rows('tickets-relations-lines')).toEqual([
    '1. 7 of the 8 tickets with “Checkout” as their scope also changed src/mail/',
    '2. 8 of the 10 tickets with src/orders/ as their scope also changed src-api/routes/order-status/',
    '3. 49 of the 62 tickets with “Cart” as their scope also changed “Stock reservation”',
    '4. 7 of the 10 tickets with src/orders/ as their scope also changed scripts/exports/',
    '5. 16 of the 24 tickets with “Coupon redeem” as their scope also changed src/pricing/',
  ]);
});

it('says under the scopes what they were counted from, and what was left out and why', async () => {
  await show({ ...answers.lines, isMapHistoryKnown: false, isKept: false } as TicketsOutsideScopeOutput);
  await openLists();
  fireEvent.click(screen.getByText('From 432 tickets merged in the last 90 days'));
  const text = panel().textContent!;
  for (const each of ['34 more could not be compared', 'A scope is the place', en.tickets.relations.historyUnknown, en.tickets.relations.notKept]) expect(text).toContain(each);
});

it('says nothing of scopes where no ticket went beyond its own often', async () => {
  await show(answers['no-line']);
  fireEvent.click(await screen.findByTestId('tickets-for-person'));
  await waitFor(() => expect(asked).toHaveBeenCalled());
  expect(screen.getByTestId('tickets-left-again-groups')).toBeTruthy();
  expect(screen.queryByTestId('tickets-relations-lines')).toBeNull();
});

it('counts on the press what is left for a person, and lists it first', async () => {
  const lines = Array.from({ length: 11 }, (_, at): PersonLine => ({ ticket: `T-${40 - at}`, title: 'Ask for a reason', line: 'L1', text: `Try it with a real order, ${at}` }));
  await show(answers['no-line'], {}, lines);
  await waitFor(() => expect(press().textContent).toBe('Left for a person 11'));
  fireEvent.click(press());
  const list = await screen.findByTestId('tickets-for-person-list');
  expect(within(list).getAllByRole('listitem')).toHaveLength(9);
  fireEvent.click(within(list).getByRole('button', { name: 'Show 2 more' }));
  expect(within(list).getAllByRole('listitem')).toHaveLength(11);
});

it('names the press by what is behind it, also where that is only the scopes, or nothing at all', async () => {
  LIST.keeps = { groups: [] };
  const { unmount } = await show(answers.lines);
  await waitFor(() => expect(press().textContent).toBe('Scopes tickets often went beyond'));
  await openLists();
  expect(rows('tickets-relations-lines')).toHaveLength(5);
  unmount();
  clearArrivalMemory();
  await show(answers['no-line']);
  fireEvent.click(await screen.findByTestId('tickets-for-person'));
  await waitFor(() => expect(screen.getByTestId('tickets-no-scopes').textContent).toContain(en.tickets.relations.none));
  LIST.keeps = KEEPS;
});

it('says on the press that things are left again where nothing is for a person', async () => {
  await show(answers.lines);
  await waitFor(() => expect(press().textContent).toBe('Left again and again'));
  expect(press().querySelectorAll('svg')).toHaveLength(1);
});

it('says that Git could not be asked, and asks again at a press', async () => {
  await show(answers.lines, {}, [], { isGitUnread: true });
  const head = screen.getByTestId('tickets-picture-says');
  await waitFor(() => expect(head.textContent).toContain('Could not ask Git which code changed'));
  answering(answers.lines);
  fireEvent.click(within(head).getByRole('button', { name: 'Read again' }));
  await waitFor(() => expect(head.textContent).toBe('No later ticket has changed earlier code yet'));
});

it('says quietly that not all later tickets were looked through', async () => {
  await show(answers.lines, {}, [], { laterNotAsked: 40 });
  await waitFor(() => expect(screen.getByTestId('tickets-picture-says').textContent).toBe('Only the next 300 tickets were checked'));
});

describe('a line', () => {
  it('opens in the panel with its reasons and tickets, and Escape leads back a level at a time', async () => {
    const { router } = await show(answers.lines);
    await openLists();
    fireEvent.click(third());
    const head = await screen.findByRole('heading', { level: 2, name: /^49 of the 62/ });
    await waitFor(() => expect(document.activeElement).toBe(head));
    expect(router.state.location.search).toEqual({ line: CART_TO_STOCK });
    await waitFor(() => expect(panel().textContent).toContain('4 of the 49 widened their scopes'));
    fireEvent.click(await screen.findByRole('button', { name: /T-741/ }));
    expect(onOpen).toHaveBeenCalledWith('T-741');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(third()).toBe(document.activeElement));
    expect(router.state.location.search).toEqual({});
    fireEvent.keyDown(third(), { key: 'Escape' });
    await waitFor(() => expect(press()).toBe(document.activeElement));
    expect(press().getAttribute('aria-expanded')).toBe('false');
  });

  it('leads to the map, where its scope is a concept', async () => {
    const { unmount } = await show(answers.lines, { line: CART_TO_STOCK });
    fireEvent.click(await screen.findByRole('button', { name: 'Show on the map' }));
    expect(onMap).toHaveBeenCalledWith(CART_TO_STOCK);
    unmount();
    await show(answers.lines, { line: 'src/orders/>scripts/exports/' });
    await waitFor(() => expect(panel().textContent).toContain('widened their scopes to include it'));
    expect(screen.queryByRole('button', { name: 'Show on the map' })).toBeNull();
  });

  it('that is a weaker one has its row in sight on the way back', async () => {
    expect(WEAKER[0]).toMatchObject({ changed: 6, of: 10 });
    await show(answers.lines, { line: 'src/orders/>src/app/router/' });
    fireEvent.click(await screen.findByTestId('tickets-relations-back'));
    await waitFor(() => expect(document.activeElement?.getAttribute('data-relation')).toBe('src/orders/>src/app/router/'));
    expect(screen.getByTestId('tickets-relations-weaker').contains(document.activeElement)).toBe(true);
  });

  it('that is gone, or goes with a new answer, leads to those there are', async () => {
    const { unmount } = await show(answers.lines, { line: 'capabilities/cart>src/gone/' });
    expect(await screen.findByTestId('tickets-relations-lines')).toBeTruthy();
    unmount();
    clearArrivalMemory();
    await show(answers.lines, { line: CART_TO_STOCK });
    await screen.findByRole('heading', { level: 2, name: /^49 of the 62/ });
    const { standing } = answers.lines;
    answering({ ...answers.lines, standing: { ...standing, lines: 'lines' in standing ? standing.lines.filter(({ changed }) => changed !== 49) : [] } } as TicketsOutsideScopeOutput);
    act(() => setStamp.now('s2'));
    await waitFor(() => expect(rows('tickets-relations-lines')).toHaveLength(4));
  });

  it('whose tickets cannot be read says why, and is read again at a press', async () => {
    await show(answers.unread, { line: CART_TO_STOCK });
    await waitFor(() => expect(panel().textContent).toContain(en.tickets.unread.unreadable));
    answering(answers.lines);
    fireEvent.click(screen.getByRole('button', { name: 'Read again' }));
    expect(await screen.findByRole('heading', { level: 2, name: /^49 of the 62/ })).toBeTruthy();
  });
});

it('tells how many weaker lines there are beyond those it shows', async () => {
  const { standing } = answers.lines;
  await show({ ...answers.lines, standing: { ...standing, weaker: [WEAKER[0]!], beyond: 1_094 } } as TicketsOutsideScopeOutput);
  await openLists();
  fireEvent.click(screen.getByText(/1,095/));
  expect(panel().textContent).toContain('The first 1 are shown.');
});

/** As WebKit presses: the button has no focus from it. */
const pressWithoutFocus = (button: HTMLElement) => {
  act(() => (document.activeElement as HTMLElement | null)?.blur());
  expect(document.activeElement).toBe(document.body);
  fireEvent.click(button);
};
const escape = () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' });

it('takes a step back with Escape after every press, also where a press gives no focus', async () => {
  const lines = Array.from({ length: 11 }, (_, at): PersonLine => ({ ticket: `T-${40 - at}`, title: 'Ask for a reason', line: 'L1', text: `Try it with a real order, ${at}` }));
  const { router } = await show(answers.lines, {}, lines);
  const isOpen = () => press().getAttribute('aria-expanded');
  const opensLists = async () => {
    pressWithoutFocus(await screen.findByTestId('tickets-for-person'));
    await screen.findByTestId('tickets-relations-lines');
  };
  await opensLists();
  escape();
  await waitFor(() => expect(isOpen()).toBe('false'));
  await opensLists();
  for (const row of [() => within(screen.getByTestId('tickets-left-again-groups')).getByRole('button'), third]) {
    pressWithoutFocus(row());
    await waitFor(() => expect(document.activeElement?.tagName).toBe('H2'));
    escape();
    await waitFor(() => expect(document.activeElement).toBe(row()));
  }
  pressWithoutFocus(third());
  pressWithoutFocus(await screen.findByTestId('tickets-relations-back'));
  await waitFor(() => expect(document.activeElement).toBe(third()));
  pressWithoutFocus(screen.getByRole('button', { name: 'Show 2 more' }));
  escape();
  await waitFor(() => expect(isOpen()).toBe('false'));
  await opensLists();
  pressWithoutFocus(within(screen.getByTestId('tickets-for-person-list')).getAllByRole('button')[0]!);
  await waitFor(() => expect(document.activeElement?.getAttribute('data-opened-head')).toBe('T-40'));
  escape();
  await waitFor(() => expect(router.state.location.search).toEqual({}));
});

it('opens a label while the tickets are still read', async () => {
  await show(answers.reading, { about: 'Windows' });
  expect(await screen.findByRole('heading', { level: 2, name: 'Windows' })).toBeTruthy();
});
