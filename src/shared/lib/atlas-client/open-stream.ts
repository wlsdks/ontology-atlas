import { Channel } from '@tauri-apps/api/core';

import { sleep } from '@/shared/lib/scheduling/sleep';

import { ask, type Failed, type Sent, type SharedCode, type Streams } from './call';

/** What a reader of a stream does with what it is told. */
export interface StreamReader<Name extends keyof Streams> {
  /** The whole present, in place of everything told before. It comes first, and again after a gap. */
  onSnapshot: (snapshot: Streams[Name]['snapshot']) => void;
  /** What changed since: each item once, in order, as Rust's `fold` of the stream takes it. */
  onItem: (item: Streams[Name]['item']) => void;
  /** There is nothing to read, or no more. Nothing is told after it. */
  onFailed: (failure: Failed<Streams[Name]['code'] | SharedCode>) => void;
}

type Whole = 'snapshot' | 'item';
/** What Rust sends (`actor-kit`, `stream.rs`). `at` is the place of an item, or of the last one a snapshot holds. */
type Frame = { kind: Whole; at: number; body: unknown } | { kind: 'marker'; of: Whole; at: number; bytes: number } | { kind: 'end' };

/** How one attachment ended: the reader closed it, it can no longer be trusted, or Rust refused it. */
type Ended<Name extends keyof Streams> = { kind: 'closed' } | { kind: 'lost'; hadItems: boolean } | { kind: 'refused'; failure: Failed<Streams[Name]['code'] | SharedCode> };

const FIRST_PAUSE_MS = 250;
const LONGEST_PAUSE_MS = 5_000;

/**
 * Reads a stream until the function it returns is called. What the page has not handed on does not pile
 * up in Rust, and after any gap the reader is told the present anew, so what it holds is never patched.
 */
export function openStream<Name extends keyof Streams>(name: Name, input: Sent<Streams[Name]['input']>, reader: StreamReader<Name>): () => void {
  const closing = new AbortController();
  void keepAttached(name, input, reader, closing.signal);
  return () => closing.abort();
}

async function keepAttached<Name extends keyof Streams>(name: Name, input: Sent<Streams[Name]['input']>, reader: StreamReader<Name>, closed: AbortSignal): Promise<void> {
  let lostInARow = 0;
  while (!closed.aborted) {
    const ended = await attach(name, input, reader, closed);
    if (ended.kind === 'closed') return;
    if (ended.kind === 'refused') {
      const { failure } = ended;
      if (failure.retry.kind !== 'after') return closed.aborted ? undefined : reader.onFailed(failure);
      await pause(failure.retry.afterMs, closed);
    } else {
      lostInARow = ended.hadItems ? 1 : lostInARow + 1;
      if (lostInARow > 1) await pause(Math.min(FIRST_PAUSE_MS * 2 ** (lostInARow - 2), LONGEST_PAUSE_MS), closed);
    }
  }
}

/** Until `ms` have passed or the reader closes. */
// eslint-disable-next-line no-restricted-syntax -- only the reader's own close rejects it, and the loop then ends
const pause = (ms: number, closed: AbortSignal) => sleep(ms, closed).catch(() => {});

/** Rust frees the callback of a channel it was given; of a refused open it made none. Tauri types no way to do it. */
const freeCallback = (channel: Channel<Frame>) =>
  (globalThis as { __TAURI_INTERNALS__?: { unregisterCallback: (id: number) => void } }).__TAURI_INTERNALS__?.unregisterCallback(channel.id);

/** One attachment, from its snapshot to its end. It is known to Rust by the id of its channel. */
function attach<Name extends keyof Streams>(name: Name, input: Sent<Streams[Name]['input']>, reader: StreamReader<Name>, closed: AbortSignal): Promise<Ended<Name>> {
  let tellsEnd!: (ended: Ended<Name>) => void;
  const ending = new Promise<Ended<Name>>((resolve) => (tellsEnd = resolve));
  let opens!: (isOpen: boolean) => void;
  const opened = new Promise<boolean>((resolve) => (opens = resolve));
  let isOver = false;
  let isReadingBody = false;
  let hadItems = false;
  let handedOn: number | null = null;
  let acknowledged: number | null = null;
  let isAcknowledging = false;

  const end = (ended: Ended<Name>) => {
    if (isOver) return;
    isOver = true;
    closed.removeEventListener('abort', close);
    tellsEnd(ended);
    void opened.then((isOpen) => (isOpen ? ask(name, { ask: 'close', attachment: frames.id }) : null));
  };
  const close = () => end({ kind: 'closed' });
  const lose = () => end({ kind: 'lost', hadItems });

  /** One at a time, for all that was handed on meanwhile. */
  const acknowledge = async () => {
    if (isAcknowledging) return;
    isAcknowledging = true;
    await opened;
    while (!isOver && acknowledged !== handedOn) {
      const through = handedOn;
      const reply = await ask<boolean, never>(name, { ask: 'acknowledge', attachment: frames.id, through });
      if (reply.kind === 'failed' || !reply.value) lose();
      acknowledged = through;
    }
    isAcknowledging = false;
  };

  const handOn = (kind: Whole, at: number, body: unknown) => {
    handedOn = at;
    hadItems ||= kind === 'item';
    try {
      if (kind === 'snapshot') reader.onSnapshot(body as Streams[Name]['snapshot']);
      else reader.onItem(body as Streams[Name]['item']);
    } finally {
      void acknowledge();
    }
  };

  /** Rust sends nothing after a marker until its body is acknowledged. */
  const readBody = async (of: Whole, at: number, bytes: number) => {
    isReadingBody = true;
    await opened;
    const body = new Uint8Array(bytes);
    for (let from = 0; from < bytes && !isOver; ) {
      const reply = await ask<ArrayBuffer, never>(name, { ask: 'part', attachment: frames.id, at, from });
      const size = reply.kind === 'ok' ? reply.value.byteLength : 0;
      if (reply.kind === 'failed' || size === 0 || from + size > bytes) return lose();
      body.set(new Uint8Array(reply.value), from);
      from += size;
    }
    if (isOver) return;
    isReadingBody = false;
    handOn(of, at, JSON.parse(new TextDecoder().decode(body)));
  };

  const isNext = (kind: Whole, at: number) => (kind === 'snapshot' ? handedOn === null || at > handedOn : handedOn !== null && at === handedOn + 1);

  const frames = new Channel<Frame>((frame) => {
    if (isOver) return;
    if (frame.kind === 'end' || isReadingBody) return lose();
    const kind = frame.kind === 'marker' ? frame.of : frame.kind;
    if (!isNext(kind, frame.at)) return lose();
    if (frame.kind === 'marker') void readBody(kind, frame.at, frame.bytes);
    else handOn(kind, frame.at, frame.body);
  });

  closed.addEventListener('abort', close);
  void ask<null, Streams[Name]['code']>(name, { ask: 'open', input, frames }).then((reply) => {
    if (reply.kind === 'failed') {
      freeCallback(frames);
      end({ kind: 'refused', failure: reply.failure });
    }
    opens(reply.kind === 'ok');
  });
  return ending;
}
