import type { OperationFailure } from '@/shared/contract/failure';
import { replyOf } from '@/shared/lib/atlas-client/call';

/** What the app rejects a read with whose deadline passed; `afterMs` is the pause that read asks for. */
export const lateRead = (afterMs = 60_000): OperationFailure => ({ code: 'deadline-passed', class: 'not-now', retry: { kind: 'after', afterMs } });

/** A mocked read that gives no answer for `ms` and is then refused as the app refuses a late one. */
export const lateAfter = (ms: number, afterMs?: number) => () => new Promise<never>((_, reject) => {
  setTimeout(() => reject(lateRead(afterMs)), ms);
});

type Fakes = Record<string, (...args: never[]) => unknown>;

/** `fakes` as the wrappers hand their answers on: a fake read resolves or rejects as Rust does, and its caller gets the reply `call` makes of that. */
export const asReplies = <T extends Fakes>(fakes: T): T =>
  Object.fromEntries(Object.entries(fakes).map(([name, fake]) => [
    name,
    name.startsWith('read') ? (...args: never[]) => replyOf((async () => fake(...args))()) : fake,
  ])) as T;
