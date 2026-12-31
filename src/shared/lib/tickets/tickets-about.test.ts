import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RowRead, TicketsSearchOutput } from '@/shared/contract/tickets';
import { invokeOf } from '@/tests/helpers/fake-operations';

import { createTicketsAbout } from './tickets-about';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', async (original) => ({ ...(await original<object>()), invoke, isTauri: () => true }));
afterEach(() => invoke.mockReset());

const MAP = { openId: 1, revision: 1, look: 0 };
const rows = (count: number): RowRead[] => Array.from({ length: count }, (_, at) => ({ kind: 'newer', number: `T-${at + 1}` }));
const read = (count: number, more: Partial<Extract<TicketsSearchOutput, { kind: 'read' }>> = {}): TicketsSearchOutput => ({ kind: 'read', rows: rows(count), hasMore: false, isStillReading: false, ...more });

/** A repository whose stamp and answers a test sets, with the concepts that were asked about. */
function shop(answer: (concept: string) => TicketsSearchOutput | Promise<TicketsSearchOutput>) {
  const of = { stamp: 's1' as string | null, answer, asked: [] as string[] };
  invoke.mockImplementation(invokeOf({
    tickets_stamp: () => ({ stamp: of.stamp }),
    tickets_search: ({ part }) => {
      const concept = part?.kind === 'concept' ? part.slug : '';
      of.asked.push(concept);
      return of.answer(concept);
    },
  }));
  return { of, about: createTicketsAbout() };
}

describe('how many tickets are about a concept', () => {
  it('is read again only once the tickets or the map moved', async () => {
    const { of, about } = shop(() => read(2));
    expect(await about.read('/shop', 'pay', MAP)).toEqual({ kind: 'counted', count: 2 });
    await about.read('/shop', 'pay', MAP);
    await about.read('/shop', 'tax', MAP);
    await about.read('/shop', 'pay', MAP);
    expect(of.asked).toEqual(['pay', 'tax']);
    of.stamp = 's2';
    of.answer = () => read(3);
    expect(await about.read('/shop', 'pay', MAP)).toEqual({ kind: 'counted', count: 3 });
    await about.read('/shop', 'pay', { ...MAP, revision: 2 });
    expect(of.asked).toEqual(['pay', 'tax', 'pay', 'pay']);
  });

  it('is asked for one concept at a time, and of those that wait for the last chosen alone', async () => {
    let answerFirst = () => undefined as void;
    const first = new Promise<void>((resolve) => { answerFirst = resolve; });
    const { of, about } = shop(async (concept) => {
      if (concept === 'one') await first;
      return read(1);
    });
    const asked = [about.read('/shop', 'one', MAP)];
    await vi.waitFor(() => expect(of.asked).toEqual(['one']));
    asked.push(...['two', 'three', 'four'].map((concept) => about.read('/shop', concept, MAP)));
    const settled = Promise.allSettled(asked);
    expect(of.asked).toEqual(['one']);
    answerFirst();
    expect((await settled).map(({ status }) => status)).toEqual(['fulfilled', 'rejected', 'rejected', 'fulfilled']);
    expect(of.asked).toEqual(['one', 'four']);
  });

  it('keeps its number beside a read that failed', async () => {
    const { of, about } = shop(() => read(2));
    await about.read('/shop', 'pay', MAP);
    of.stamp = null;
    of.answer = () => ({ kind: 'unread', why: 'unreadable' });
    await expect(about.read('/shop', 'pay', MAP)).rejects.toThrow('unreadable');
    expect(about.known('/shop', 'pay')).toEqual({ kind: 'counted', count: 2 });
  });

  it('is no number past fifty or without leave, and no place without Git', async () => {
    const answers = { many: read(50, { hasMore: true }), closed: { kind: 'unread', why: 'not-granted' }, bare: { kind: 'unread', why: 'no-repository' } } as const;
    const { about } = shop((concept) => answers[concept as keyof typeof answers]);
    expect(await about.read('/shop', 'many', MAP)).toEqual({ kind: 'not-counted' });
    expect(await about.read('/shop', 'closed', MAP)).toEqual({ kind: 'not-counted' });
    expect(await about.read('/shop', 'bare', MAP)).toEqual({ kind: 'no-place' });
  });

  it('goes on while old tickets are read, and promises none before one is found', async () => {
    const { of, about } = shop(() => read(0, { isStillReading: true }));
    expect(await about.read('/shop', 'pay', MAP)).toBeNull();
    of.answer = () => read(1, { isStillReading: true });
    expect(await about.read('/shop', 'pay', MAP)).toEqual({ kind: 'not-counted' });
    of.answer = () => ({ kind: 'map-moved' });
    expect(await about.read('/shop', 'pay', MAP)).toEqual({ kind: 'not-counted' });
    of.answer = () => read(4);
    expect(await about.read('/shop', 'pay', MAP)).toEqual({ kind: 'counted', count: 4 });
  });
});
