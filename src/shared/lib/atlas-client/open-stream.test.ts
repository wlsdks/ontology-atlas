import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { invokeOf, type StreamFake } from '@/tests/helpers/fake-operations';

import { openStream } from './open-stream';

declare module './call' {
  interface Streams {
    /** A stream of these tests alone. */
    shelf_books: { kind: 'stream'; input: { shelf: string }; snapshot: number[]; item: number; code: 'no-shelf' };
  }
}

const native = vi.hoisted(() => ({ invoke: vi.fn(), channels: 0 }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: native.invoke,
  Channel: class {
    id = (native.channels += 1);
    onmessage: (frame: unknown) => void;
    constructor(onmessage: (frame: unknown) => void) {
      this.onmessage = onmessage;
    }
  },
}));
vi.mock('@/shared/lib/desktop-shell/native-invoke', () => ({ nativeInvoke: () => null }));

const noShelf = { code: 'no-shelf', class: 'changed', retry: { kind: 'never' } } as const;

/** The shelf as a screen holds it, which refuses an item that does not follow what it holds. */
function screen() {
  const shown = { books: null as number[] | null, snapshots: 0, failures: [] as string[] };
  return {
    shown,
    reader: {
      onSnapshot: (books: number[]) => {
        shown.books = [...books];
        shown.snapshots += 1;
      },
      onItem: (book: number) => {
        if (!shown.books || book !== shown.books.length + 1) throw new Error(`book ${book} came after ${shown.books?.length}`);
        shown.books.push(book);
      },
      onFailed: ({ code }: { code: string }) => shown.failures.push(code),
    },
  };
}

const settled = () => vi.advanceTimersByTimeAsync(60_000);
const asks = () => native.invoke.mock.calls.map(([, sent]) => (sent as { ask: string }).ask);

beforeEach(() => {
  vi.useFakeTimers();
  native.invoke.mockReset();
});
afterEach(() => vi.useRealTimers());

describe('a stream read through the typed fake', () => {
  type Tell = Parameters<StreamFake<'shelf_books'>['open']>[1];
  let tells: Tell[];
  const app = (open: StreamFake<'shelf_books'>['open'] = (_, tell) => (tells.push(tell), tell.snapshot([1]))) => {
    tells = [];
    native.invoke.mockImplementation(invokeOf({ shelf_books: { open } }));
  };

  it('tells the snapshot and then each item, and acknowledges the last of those it handed on together', async () => {
    app();
    const { shown, reader } = screen();
    openStream('shelf_books', { shelf: 'hall' }, reader);
    tells[0]!.item(2);
    tells[0]!.item(3);
    expect(shown.books).toEqual([1, 2, 3]);
    await settled();
    const [[, opened], ...rest] = native.invoke.mock.calls;
    expect(opened).toMatchObject({ ask: 'open', input: { shelf: 'hall' } });
    expect(rest).toEqual([['shelf_books', { ask: 'acknowledge', attachment: opened.frames.id, through: 3 }]]);
  });

  it('attaches again at once when its owner ends it, and slower while that goes on', async () => {
    app();
    const { shown, reader } = screen();
    openStream('shelf_books', { shelf: 'hall' }, reader);
    tells[0]!.end();
    await vi.advanceTimersByTimeAsync(0);
    expect(tells).toHaveLength(2);
    tells[0]!.item(2);
    expect(shown.books, '[R-PAGE-22] an ended attachment tells nothing').toEqual([1]);
    tells[1]!.end();
    await vi.advanceTimersByTimeAsync(249);
    expect(tells).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(tells).toHaveLength(3);
  });

  it('says why there is nothing to read, once, and asks again only for a failure that passes', async () => {
    app(() => ({ refused: noShelf }));
    const gone = screen();
    openStream('shelf_books', { shelf: 'hall' }, gone.reader);
    await settled();
    expect(gone.shown.failures).toEqual(['no-shelf']);
    expect(asks()).toEqual(['open']);

    let isStarting = true;
    app((_, tell) => (isStarting ? { refused: { code: 'act-busy', class: 'not-now', retry: { kind: 'after', afterMs: 400 } } } : tell.snapshot([1])));
    const late = screen();
    openStream('shelf_books', { shelf: 'hall' }, late.reader);
    await vi.advanceTimersByTimeAsync(399);
    isStarting = false;
    expect(late.shown.books).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(late.shown).toMatchObject({ books: [1], failures: [] });
  });

  it('closes what it opened, even while that is on its way or between two attachments', async () => {
    app();
    const { shown, reader } = screen();
    openStream('shelf_books', { shelf: 'hall' }, reader)();
    tells[0]!.item(2);
    await settled();
    expect(shown.books).toEqual([1]);
    expect(asks()).toEqual(['open', 'close']);

    const close = openStream('shelf_books', { shelf: 'hall' }, reader);
    tells[1]!.end();
    await vi.advanceTimersByTimeAsync(0);
    tells[2]!.end();
    await vi.advanceTimersByTimeAsync(0);
    close();
    await settled();
    expect(tells).toHaveLength(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('goes on after a reader that throws, and acknowledges what it was handed', async () => {
    app();
    const { reader } = screen();
    openStream('shelf_books', { shelf: 'hall' }, reader);
    expect(() => tells[0]!.item(9)).toThrow('book 9');
    await settled();
    expect(native.invoke.mock.lastCall![1]).toMatchObject({ ask: 'acknowledge', through: 2 });
  });
});

describe('the callback Tauri keeps for a channel', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is freed for each refused opening, which Rust never had a channel of', async () => {
    const unregisterCallback = vi.fn();
    vi.stubGlobal('__TAURI_INTERNALS__', { unregisterCallback });
    let refusals = 2;
    const busy = { code: 'act-busy', class: 'not-now', retry: { kind: 'after', afterMs: 10 } } as const;
    native.invoke.mockImplementation(invokeOf({ shelf_books: { open: (_, tell) => ((refusals -= 1) < 0 ? tell.snapshot([1]) : { refused: busy }) } }));
    openStream('shelf_books', { shelf: 'hall' }, screen().reader);
    await settled();
    const channels = native.invoke.mock.calls.filter(([, sent]) => sent.ask === 'open').map(([, sent]) => sent.frames.id);
    expect(channels).toHaveLength(3);
    expect(unregisterCallback.mock.calls.flat()).toEqual(channels.slice(0, 2));
  });
});

describe('what an attachment cannot go on after', () => {
  const answers = (table: Record<string, unknown>) => native.invoke.mockImplementation((_, { ask }: { ask: string }) => Promise.resolve(table[ask] ?? null));
  const send = (frame: object) => native.invoke.mock.calls.findLast(([, sent]) => sent.ask === 'open')![1].frames.onmessage(frame);
  const attachments = () => asks().filter((ask) => ask === 'open').length;

  it.each([
    ['an acknowledgement of an attachment Rust no longer has', { acknowledge: false }, [{ kind: 'snapshot', at: 1, body: [1] }]],
    ['a body Rust no longer holds', { acknowledge: true, part: new ArrayBuffer(0) }, [{ kind: 'marker', of: 'snapshot', at: 1, bytes: 3 }]],
    ['a frame while a body is read', { acknowledge: true, part: new TextEncoder().encode('[1]').buffer }, [{ kind: 'marker', of: 'snapshot', at: 1, bytes: 3 }, { kind: 'marker', of: 'snapshot', at: 1, bytes: 3 }]],
    ['an item before any snapshot', { acknowledge: true }, [{ kind: 'item', at: 1, body: 1 }]],
  ])('%s', async (_, table, frames) => {
    answers(table);
    const { shown, reader } = screen();
    openStream('shelf_books', { shelf: 'hall' }, reader);
    frames.forEach(send);
    await vi.advanceTimersByTimeAsync(0);
    expect(attachments(), '[R-PAGE-22] it attaches again').toBe(2);
    answers({ acknowledge: true });
    send({ kind: 'snapshot', at: 2, body: [1, 2] });
    expect(shown.books).toEqual([1, 2]);
    await settled();
    expect(attachments()).toBe(2);
  });
});

const KEPT = 4;
const ON_WAY = 3;
const PART_BYTES = 5;

interface Attached {
  channel: { onmessage: (frame: unknown) => void };
  /** Sent and not yet with the page. */
  wire: { at?: number }[];
  told: number | null;
  onWay: number[];
  marked: { at: number; body: Uint8Array } | null;
}

/** A shelf that keeps the rules of `actor-kit`'s `stream.rs`, with small numbers and a bridge the test can disturb. */
class Shelf {
  books: number[] = [];
  attached = new Map<number, Attached>();
  waiting: (() => void)[] = [];
  isHeld = true;

  publish = () => {
    this.books = [...this.books, this.books.length + 1];
    this.attached.forEach((one) => this.send(one));
  };

  /** `isLarge` is told from the place, so a page that attaches again meets markers too. */
  private send(one: Attached) {
    for (;;) {
      const newest = this.books.length;
      const isBehind = one.told === null || newest - one.told > KEPT;
      if (one.marked || one.onWay.length >= (isBehind ? 1 : ON_WAY) || one.told === newest) return;
      const at = isBehind ? newest : one.told! + 1;
      const kind = isBehind ? 'snapshot' : 'item';
      const body = isBehind ? this.books : at;
      const isLarge = at % 3 === 0;
      if (isLarge && one.onWay.length > 0) return;
      one.told = at;
      one.onWay.push(at);
      if (isLarge) one.marked = { at, body: new TextEncoder().encode(JSON.stringify(body)) };
      one.wire.push(isLarge ? ({ kind: 'marker', of: kind, at, bytes: one.marked!.body.length } as object) : { kind, at, body });
    }
  }

  private answer(sent: { ask: string; attachment: number; frames: Attached['channel'] & { id: number }; through: number; at: number; from: number }): unknown {
    if (sent.ask === 'open') {
      const one: Attached = { channel: sent.frames, wire: [], told: null, onWay: [], marked: null };
      this.attached.set(sent.frames.id, one);
      this.send(one);
      return null;
    }
    const one = this.attached.get(sent.attachment);
    if (sent.ask === 'close') return void this.attached.delete(sent.attachment);
    if (sent.ask === 'part') return (one?.marked?.at === sent.at ? one.marked.body.slice(sent.from, sent.from + PART_BYTES) : new Uint8Array()).buffer;
    if (!one) return false;
    one.onWay = one.onWay.filter((at) => at > sent.through);
    if (one.marked && one.marked.at <= sent.through) one.marked = null;
    this.send(one);
    return true;
  }

  /** Rust answers in the order it was asked; the page hears it when the test lets it. */
  invoke = (_: string, sent: never) => {
    const answer = this.answer(sent);
    return new Promise((resolve) => {
      if (this.isHeld) this.waiting.push(() => resolve(answer));
      else resolve(answer);
    });
  };

  one = (which: number) => [...this.attached.values()][which % Math.max(1, this.attached.size)];

  deliver = (one: Attached | undefined) => {
    const frame = one?.wire.shift();
    if (frame) one!.channel.onmessage(frame);
  };

  answerAll = () => {
    this.isHeld = false;
    this.waiting.splice(0).forEach((answer) => answer());
  };
}

type Does = 'publish' | 'deliver' | 'answer' | 'lose' | 'swap' | 'repeat' | 'forget-body' | 'forget' | 'end' | 'wait';
const does: [Does, number][] = [['publish', 10], ['deliver', 10], ['answer', 10], ['lose', 1], ['swap', 1], ['repeat', 1], ['forget-body', 1], ['forget', 1], ['end', 1], ['wait', 1]];

describe('a stream over a bridge that loses, swaps and repeats', () => {
  it('shows what a fresh attachment is told, and never a book out of order', async () => {
    const step = fc.tuple(fc.oneof(...does.map(([what, weight]) => ({ weight, arbitrary: fc.constant(what) }))), fc.nat(3));
    await fc.assert(
      fc.asyncProperty(fc.array(step, { minLength: 1, maxLength: 60 }), async (steps) => {
        const shelf = new Shelf();
        native.invoke.mockImplementation(shelf.invoke);
        const { shown, reader } = screen();
        const close = openStream('shelf_books', { shelf: 'hall' }, reader);
        for (const [what, which] of steps) {
          const one = shelf.one(which);
          if (what === 'publish') shelf.publish();
          if (what === 'deliver') shelf.deliver(one);
          if (what === 'answer') shelf.waiting.shift()?.();
          // The page learns of a lost frame by a later one.
          if (what === 'lose' && one?.wire[1] && one.wire[0]!.at! < (one.wire[1].at ?? Infinity)) one.wire.shift();
          if (what === 'swap' && one && one.wire.length > 1) one.wire.unshift(...one.wire.splice(0, 2).reverse());
          if (what === 'repeat' && one?.wire[0]) one.wire.unshift(one.wire[0]);
          if (what === 'forget-body' && one?.marked) one.marked.at = -1;
          if (what === 'forget') shelf.attached.clear();
          if (what === 'end') one?.wire.push({ kind: 'end' } as object);
          if (what === 'wait') await vi.advanceTimersByTimeAsync(1_000);
          await vi.advanceTimersByTimeAsync(0);
        }
        shelf.answerAll();
        // A forgotten page hears so by its next acknowledgement; one with nothing to acknowledge is ended here.
        for (let round = 0; round < 60 || shown.books?.length !== shelf.books.length; round += 1) {
          if (round > 200) throw new Error(`stuck at ${shown.books} of ${shelf.books}`);
          if (shelf.attached.size === 0) [...native.invoke.mock.calls].findLast(([, sent]) => sent.ask === 'open')?.[1].frames.onmessage({ kind: 'end' });
          for (const one of shelf.attached.values()) shelf.deliver(one);
          await vi.advanceTimersByTimeAsync(5_000);
        }
        expect(shown.books).toEqual(shelf.books);
        expect(shown.failures).toEqual([]);
        close();
        await vi.advanceTimersByTimeAsync(0);
        expect(shelf.attached.size, 'nothing is left open').toBe(0);
      }),
      { numRuns: 300 },
    );
  });
});
