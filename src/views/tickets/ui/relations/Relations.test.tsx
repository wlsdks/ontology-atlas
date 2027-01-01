import { useState } from 'react';
import { IntlProvider } from 'use-intl';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { TicketsOutsideScopeOutput } from '@/shared/contract/tickets';
import { clearArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { ticketsSearch } from '@/shared/lib/navigation/screen-searches';
import { answerOfLine, concept, folder, LINES, outsideAnswers, partsOf, told, WEAKER } from '@/tests/e2e/tickets/outside-answers';
import { invokeOf } from '@/tests/helpers/fake-operations';
import { renderScreenInRouter } from '@/tests/helpers/app-router';
import { FixedLocalVault, type FixedVault } from '@/tests/helpers/fixed-local-vault';

import en from '../../../../../messages/en.json';
import ko from '../../../../../messages/ko.json';
import { useTicketWords } from '../use-ticket-words';
import { Relations } from './Relations';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', async (original) => ({ ...(await original<object>()), invoke, isTauri: () => true }));

/** The names drawn since it was emptied, one for each time. */
const drawn = vi.hoisted(() => [] as string[]);
vi.mock('@/shared/ui/marks/place-name', async (original) => {
  const marks = await original<typeof import('@/shared/ui/marks/place-name')>();
  return {
    ...marks,
    PlaceName: (props: Parameters<typeof marks.PlaceName>[0]) => {
      drawn.push(props.name.text);
      return marks.PlaceName(props);
    },
  };
});

const NOW = Date.parse('2026-12-31T09:00:00.000Z');
const answers = outsideAnswers(NOW);
const VAULT = { manifest: { docs: [['checkout', 'Checkout'], ['cart', 'Cart'], ['stock-reservation', 'Stock reservation'], ['coupon-redeem', 'Coupon redeem'], ['faq', 'FAQ']].map(([slug, title]) => ({ slug: `capabilities/${slug}`, title, frontmatter: {} })) } } as unknown as FixedVault;
const onOpen = vi.fn();
const onList = vi.fn();
const onMap = vi.fn();
beforeEach(() => {
  clearArrivalMemory();
  onOpen.mockReset();
  onMap.mockReset();
});

function Tab({ search }: { search: ReturnType<typeof ticketsSearch> }) {
  const words = useTicketWords(NOW);
  const [stamp, now] = useState('s1');
  Object.assign(setStamp, { now });
  return <Relations root="/shop" map={{ openId: 1, revision: 1, look: 0 }} stamp={stamp} keeps={KEEPS} asked={search} words={words} unread={(why) => <p>{`unread ${why}`}</p>} onShow={showNow} onOpen={onOpen} onMade={() => {}} onList={onList} onMap={onMap} />;
}
const KEEPS = { groups: [{ about: 'Windows', tickets: 3, lines: [] }] };
const setStamp: { now: (stamp: string) => void } = { now: () => {} };
const onShow: { now: (opened: object) => void } = { now: () => {} };
/** The router is there only after the first drawing. */
const showNow = (opened: object) => onShow.now(opened);

async function show(answer: TicketsOutsideScopeOutput, opened: { line?: string; part?: string; about?: string } = {}, locale: 'en' | 'ko' = 'en') {
  invoke.mockImplementation(invokeOf({ tickets_outside_scope: () => answer, tickets_of_line: (input) => answerOfLine(NOW, answer, input) }, () => Promise.resolve(null)));
  window.history.replaceState({}, '', `/${locale}/tickets/?${new URLSearchParams(opened)}`);
  const view = await renderScreenInRouter((search) => (
    <IntlProvider locale={locale} messages={{ en, ko }[locale]} timeZone="UTC"><FixedLocalVault vault={VAULT}><Tab search={search} /></FixedLocalVault></IntlProvider>
  ), { validateSearch: ticketsSearch });
  onShow.now = (next) => void view.router.navigate({ to: `/${locale}/tickets/`, search: next, replace: true } as never);
  await waitFor(() => expect(screen.getByTestId('tickets-relations').textContent).not.toBe(''));
  return view;
}
const tab = () => screen.getByTestId('tickets-relations');
const rows = (of: string) => within(screen.getByTestId(of)).getAllByRole('button').filter((button) => button.hasAttribute('data-relation')).map((button) => button.getAttribute('aria-label'));

it('leads from a line to the map, where its scope is a concept', async () => {
  const { unmount } = await show(answers.lines, { line: 'capabilities/cart>capabilities/stock-reservation' });
  fireEvent.click(await screen.findByRole('button', { name: 'Show on the map' }));
  expect(onMap).toHaveBeenCalledWith('capabilities/cart>capabilities/stock-reservation');
  unmount();
  await show(answers.lines, { line: 'src/orders/>scripts/exports/' });
  await waitFor(() => expect(tab().textContent).toContain('widened their scopes to include it'));
  expect(screen.queryByRole('button', { name: 'Show on the map' })).toBeNull();
});

describe('says the words and figures of the answer', () => {
  it('for lines', async () => {
    await show(answers.lines);
    expect(tab().textContent).toContain('From 432 tickets merged in the last 90 days');
    expect(rows('tickets-relations-lines')).toEqual([
      '1. 7 of the 8 tickets with “Checkout” as their scope also changed src/mail/',
      '2. 8 of the 10 tickets with src/orders/ as their scope also changed src-api/routes/order-status/',
      '3. 49 of the 62 tickets with “Cart” as their scope also changed “Stock reservation”',
      '4. 7 of the 10 tickets with src/orders/ as their scope also changed scripts/exports/',
      '5. 16 of the 24 tickets with “Coupon redeem” as their scope also changed src/pricing/',
    ]);
    fireEvent.click(screen.getByText('34 more could not be compared'));
    const why = tab().textContent!;
    expect(why).toContain('22');
    expect(why).toContain('12');
    expect(why.match(/A scope is the place/g)).toHaveLength(1);
  });

  it('for few', async () => {
    const { few } = answers;
    await show(few);
    const text = tab().textContent!;
    expect(text).toContain('The 5 tickets merged in the last 90 days.');
    expect(text).toContain('Once 8 tickets have the same place');
    expect(text).toMatch(/has the most so far:\s4\./);
    expect(screen.queryByTestId('tickets-relations-picture')).toBeNull();
    const list = within(screen.getByTestId('tickets-relations-few')).getAllByRole('button');
    expect(list.map((row) => row.dataset.fewRow)).toEqual(['T-20', 'T-19', 'T-18', 'T-17', 'T-16']);
    expect(list[1]!.textContent, 'the places beyond those it names').toContain('+11');
    expect(list[2]!.textContent).toContain('Stayed in scope');
    expect(list[3]!.textContent).toContain('Git could not tell what it changed');
    expect(list[4]!.textContent).toContain('No scope to compare with');
    fireEvent.click(list[1]!);
    expect(onOpen).toHaveBeenCalledWith('T-19');
  });

  it('for no line', async () => {
    await show(answers['no-line']);
    expect(tab().textContent).toContain(en.tickets.relations.none);
    expect(screen.queryByTestId('tickets-relations-picture')).toBeNull();
    expect(screen.getByTestId('tickets-relations-parts')).toBeTruthy();
  });

  it('for too many without a scope, where nothing is claimed of the rest', async () => {
    await show(answers['too-many-without-scope'], { part: 'capabilities/cart' });
    const text = tab().textContent!;
    expect(text).toContain('200 of 420 merged tickets');
    expect(text).not.toContain('From 208');
    await screen.findByTestId('tickets-of-line');
    expect(tab().textContent, 'a part is not judged either').not.toContain(en.tickets.relations.seldom);
  });

  it('for none merged, and none lately', async () => {
    const { unmount } = await show(answers['none-merged']);
    expect(tab().textContent).toContain(en.tickets.relations.noneMerged);
    expect(tab().textContent).toContain('9 tickets are open');
    fireEvent.click(screen.getByRole('button', { name: 'Show the list' }));
    expect(onList).toHaveBeenCalledTimes(1);
    unmount();
    clearArrivalMemory();
    await show(answers['none-lately']);
    expect(tab().textContent).toContain('The last one was merged on August 2, 2026');
    expect(screen.getByRole('button', { name: 'Show the list' })).toBeTruthy();
  });

  it('for a first reading, and for tickets that were not read', async () => {
    const { unmount } = await show(answers.reading);
    await waitFor(() => expect(tab().textContent).toContain('1,200 of 30,000'));
    unmount();
    const later = await show(answers['reading-git']);
    await waitFor(() => expect(tab().textContent).toContain(en.tickets.relations.readingGit));
    later.unmount();
    await show(answers.unread);
    expect(await screen.findByText('unread unreadable')).toBeTruthy();
  });

  it('where Git could not tell what the concepts had before', async () => {
    await show({ ...answers.lines, isMapHistoryKnown: false } as TicketsOutsideScopeOutput);
    expect(tab().textContent).toContain(en.tickets.relations.historyUnknown);
  });

  it('for a store that keeps nothing and a folder without a map', async () => {
    await show(answers['no-map']);
    expect(tab().textContent).toContain(en.tickets.relations.notKept);
    expect(tab().textContent).toContain(en.tickets.relations.noMap);
    expect(tab().textContent).not.toContain(en.tickets.relations.historyUnknown);
    expect(screen.getByRole('link', { name: en.tickets.relations.openMap }).getAttribute('href')).toBe('/en/topology/');
  });
});

it('draws as many amber pieces as tickets changed, and says the same figures', async () => {
  for (const [changed, of] of [[1, 1], [7, 8], [41, 42], [22, 43], [999, 1_000], [1_999, 2_000]] as const) {
    clearArrivalMemory();
    const lines = [{ from: folder('a'), to: folder('b'), changed, of, work: { kind: 'none' } } as const];
    const { unmount } = await show(told(NOW, { kind: 'lines', lines, weaker: [], beyond: 0 }, { parts: partsOf(lines) }));
    const says = `${changed.toLocaleString('en')} of ${of.toLocaleString('en')}`;
    expect(screen.getByTestId('tickets-relations-lines').textContent).toContain(says);
    const pieces = screen.getByTestId('tickets-relations-picture').querySelectorAll('[data-changed]');
    expect(pieces, says).toHaveLength(of <= 42 ? changed : 1);
    unmount();
  }
});

it.each([
  ['nothing', {}],
  ['a line', { line: 'capabilities/coupon-redeem>src/pricing/' }],
  ['a part', { part: 'src/orders/' }],
])('draws only the row the pointer comes to and the one it leaves, while %s is open', async (_, opened) => {
  await show(answers.lines, opened);
  if ('line' in opened || 'part' in opened) await screen.findByTestId('tickets-of-line');
  const row = (at: number) => screen.getByRole('button', { name: new RegExp(`^${at}\\. `) });
  const wire = () => screen.getByTestId('tickets-relations-picture').querySelector('g[data-line="capabilities/checkout>src/mail/"] [data-wire]')!;
  const thin = wire().getAttribute('stroke-width');
  drawn.length = 0;
  fireEvent.pointerEnter(row(1));
  expect(drawn).toEqual(['Checkout', 'src/mail/']);
  expect([thin, wire().getAttribute('stroke-width')]).toEqual(['2', '3']);
  drawn.length = 0;
  fireEvent.pointerEnter(row(3));
  expect(drawn).toEqual(['Checkout', 'src/mail/', 'Cart', 'Stock reservation']);
});

it('leaves out the parts no ticket had as its scope while there are many, and shows all of a few', async () => {
  const counts = () => [...tab().querySelectorAll<HTMLElement>('[data-part-row]')].map((row) => Number.parseInt(row.textContent!, 10));
  const { unmount } = await show(answers.lines);
  expect(counts().length).toBeGreaterThan(14);
  expect(Math.min(...counts())).toBeGreaterThan(0);
  unmount();
  clearArrivalMemory();
  await show(answers['no-map']);
  expect(counts()).toContain(0);
});

it('names folders that would be cut to the same words by what differs, and keeps the whole path for a voice and the pointer', async () => {
  const deep = (part: string) => folder(`src/integrations/payment-providers/${part}/reconciliation-of-late-refunds/server`);
  const lines = [{ from: deep('card'), to: deep('bank'), changed: 7, of: 8, work: { kind: 'none' } } as const];
  await show(told(NOW, { kind: 'lines', lines, weaker: [], beyond: 0 }, { parts: partsOf(lines) }));
  const [first] = screen.getAllByText('…/card/…/server/');
  expect(first!.parentElement!.title).toBe('src/integrations/payment-providers/card/reconciliation-of-late-refunds/server/');
  expect(screen.getByRole('button', { name: /^1\. .*providers\/card\/.*providers\/bank\// })).toBeTruthy();
  expect(screen.getAllByText('…/bank/…/server/')).toHaveLength(2);
});

it('has in the list and the parts whatever the picture shows', async () => {
  await show(answers.lines);
  const picture = screen.getByTestId('tickets-relations-picture');
  const listed = new Set([...tab().querySelectorAll<HTMLElement>('[data-relation]')].map(({ dataset }) => dataset.relation));
  const field = screen.getByTestId('tickets-relations-find');
  const parts = new Set([...tab().querySelectorAll<HTMLElement>('[data-part-row]')].map(({ dataset }) => dataset.partRow));
  const [lines, boxes] = [[...picture.querySelectorAll<HTMLElement>('[data-line]')], [...picture.querySelectorAll<HTMLElement>('[data-part]')]];
  expect(lines.length).toBeGreaterThanOrEqual(LINES.length);
  expect(boxes.length).toBeGreaterThanOrEqual(8);
  for (const { dataset } of lines) expect(listed).toContain(dataset.line);
  for (const { dataset } of boxes) {
    if (parts.has(dataset.part)) continue;
    // One no ticket had as its scope is there as soon as it is looked for.
    fireEvent.change(field, { target: { value: dataset.part } });
    expect(tab().querySelector(`[data-part-row="${dataset.part}"]`), dataset.part).not.toBeNull();
    fireEvent.change(field, { target: { value: '' } });
  }
});

describe('what is opened', () => {
  it('is a line with its reasons and tickets, and closes by its row, its cross and Escape', async () => {
    const { router } = await show(answers.lines);
    const row = () => screen.getByRole('button', { name: /^3\. / });
    row().focus();
    for (const close of [() => fireEvent.click(row()), () => fireEvent.click(screen.getByTestId('tickets-relations-close')), () => fireEvent.keyDown(row(), { key: 'Escape' })]) {
      fireEvent.click(row());
      expect(await screen.findByRole('heading', { level: 2, name: /^49 of the 62/ })).toBeTruthy();
      expect(router.state.location.search).toEqual({ line: 'capabilities/cart>capabilities/stock-reservation' });
      await waitFor(() => expect(tab().textContent).toContain('4 of the 49 widened their scopes'));
      close();
      await waitFor(() => expect(row().getAttribute('aria-pressed')).toBe('false'));
      expect(router.state.location.search).toEqual({});
    }
    fireEvent.click(row());
    fireEvent.click(await screen.findByRole('button', { name: /T-741/ }));
    expect(onOpen).toHaveBeenCalledWith('T-741');
  });

  it('is a weaker line, whose row is shown for it', async () => {
    const { from, to } = WEAKER[0]!;
    await show(answers.lines, { line: 'src/orders/>src/app/router/' });
    expect([from, to]).toEqual([folder('src/orders'), folder('src/app/router')]);
    expect(rows('tickets-relations-weaker')[0]).toMatch(/^6 of the 10/);
    expect(screen.getByTestId('tickets-relations-picture').querySelectorAll('[data-wire-weaker]').length).toBeGreaterThan(0);
  });

  it('is a part found by its name, which stands in the address by its place', async () => {
    const { router } = await show(answers.lines);
    fireEvent.change(screen.getByTestId('tickets-relations-find'), { target: { value: 'FAQ' } });
    const found = [...screen.getByTestId('tickets-relations-parts').querySelectorAll<HTMLElement>('[data-part-row]')];
    expect(found.map(({ dataset }) => dataset.partRow)).toEqual(['capabilities/faq']);
    fireEvent.click(found[0]!);
    await waitFor(() => expect(router.state.location.search).toEqual({ part: 'capabilities/faq' }));
    expect(concept('faq')).toEqual({ kind: 'concept', concept: 'capabilities/faq' });
    expect(tab().textContent, 'five tickets are too few to tell').toContain('5');
    await waitFor(() => expect(within(screen.getByTestId('tickets-of-line')).getAllByRole('button')).toHaveLength(5));
  });

  describe('when a new answer comes', () => {
    const third = () => screen.getByRole('button', { name: /49 of the 62/ });
    const { standing } = answers.lines as Extract<TicketsOutsideScopeOutput, { kind: 'told' }>;
    const { lines, weaker, beyond } = standing as Extract<typeof standing, { kind: 'lines' }>;
    async function opensThenHears(next: Partial<{ lines: typeof lines; weaker: typeof weaker }>) {
      await show(answers.lines);
      third().focus();
      fireEvent.click(third());
      await screen.findByTestId('tickets-relations-close');
      const answer = { ...answers.lines, standing: { kind: 'lines', lines, weaker, beyond, ...next } } as TicketsOutsideScopeOutput;
      invoke.mockImplementation(invokeOf({ tickets_outside_scope: () => answer, tickets_of_line: (input) => answerOfLine(NOW, answer, input) }, () => Promise.resolve(null)));
      act(() => setStamp.now('s2'));
    }

    it('keeps the row of an opened line that became a weaker one in sight, and the focus on it', async () => {
      await opensThenHears({ lines: lines.filter(({ changed }) => changed !== 49), weaker: [lines[2]!, ...weaker] });
      await waitFor(() => expect(within(screen.getByTestId('tickets-relations-weaker')).getByRole('button', { name: /^49 of the 62/ })).toBeTruthy());
      await waitFor(() => expect(document.activeElement).toBe(third()));
    });

    it('leads the focus from an opened line that is gone to the tab', async () => {
      const tabOfPage = document.body.appendChild(Object.assign(document.createElement('button'), { id: 'tickets-tab-relations' }));
      await opensThenHears({ lines: lines.filter(({ changed }) => changed !== 49) });
      await waitFor(() => expect(screen.queryByRole('button', { name: /49 of the 62/ })).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(tabOfPage));
      tabOfPage.remove();
    });
  });

  it('leaves the focus alone once a press on empty space took it away', async () => {
    await show(answers.lines);
    const { standing } = answers.lines as Extract<TicketsOutsideScopeOutput, { kind: 'told' }>;
    const { lines } = standing as Extract<typeof standing, { kind: 'lines' }>;
    const third = screen.getByRole('button', { name: /^3\. / });
    third.focus();
    fireEvent.click(third);
    await screen.findByTestId('tickets-relations-close');
    act(() => third.blur());
    fireEvent.pointerUp(tab());
    const answer = { ...answers.lines, standing: { ...standing, lines: lines.filter(({ changed }) => changed !== 49) } } as TicketsOutsideScopeOutput;
    const tabOfPage = document.body.appendChild(Object.assign(document.createElement('button'), { id: 'tickets-tab-relations' }));
    invoke.mockImplementation(invokeOf({ tickets_outside_scope: () => answer }, () => Promise.resolve(null)));
    act(() => setStamp.now('s2'));
    await waitFor(() => expect(screen.queryByRole('button', { name: /49 of the 62/ })).toBeNull());
    expect(document.activeElement).toBe(document.body);
    tabOfPage.remove();
  });

  it('tells how many weaker lines there are beyond those it shows', async () => {
    const standing = { kind: 'lines' as const, lines: [...LINES], weaker: [WEAKER[0]!], beyond: 1_094 };
    await show(told(NOW, standing, { parts: partsOf(LINES) }));
    fireEvent.click(screen.getByText(/1,095/));
    expect(tab().textContent).toContain('The first 1 are shown.');
  });

  it.each([true, false])('says that nothing stands out for a part only where all of it was told: %s', async (isJudged) => {
    const place = folder('src/orders');
    await show(told(NOW, { kind: 'no-line' }, { parts: [{ place, tickets: 9, lines: 0, isJudged }] }), { part: 'src/orders/' });
    await screen.findByTestId('tickets-of-line');
    expect(tab().textContent!.includes(en.tickets.relations.seldom)).toBe(isJudged);
    expect(tab().textContent!.includes(en.tickets.relations.cannotTell)).toBe(!isJudged);
  });

  it('shows no line that is gone', async () => {
    await show(answers.lines, { line: 'capabilities/cart>src/gone/' });
    expect(screen.getByTestId('tickets-relations-parts')).toBeTruthy();
    expect(screen.queryByTestId('tickets-relations-close')).toBeNull();
  });
});

it('opens a group while the tickets are still read', async () => {
  await show(answers.reading, { about: 'Windows' });
  expect(screen.getByRole('heading', { level: 2, name: 'Windows' })).toBeTruthy();
});

const { few } = answers;
const manyOfFew = few.kind === 'told' ? { ...few, basis: { ...few.basis, merged: 25 } } : few;
it.each([
  ['the lines', answers.lines, '432'],
  ['more tickets than are listed', manyOfFew, '25'],
])('tells a voice once that a reading ended with %s', async (_, ended, says) => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let answer: TicketsOutsideScopeOutput = answers.reading;
  await show(answer);
  invoke.mockImplementation(invokeOf({ tickets_outside_scope: () => answer }, () => Promise.resolve(null)));
  await waitFor(() => expect(tab().textContent).toContain('1,200'));
  expect(screen.getByTestId('tickets-relations-says').textContent).toBe('');
  answer = ended;
  await act(() => vi.advanceTimersByTimeAsync(600));
  expect(screen.getByTestId('tickets-relations-says').textContent).toContain(says);
  vi.useRealTimers();
});
