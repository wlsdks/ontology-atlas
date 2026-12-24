import type { OperationFailure } from '@/shared/contract/failure';
import type * as WorkStatus from '@/shared/lib/work-status/tauri-work-status';
import type * as WorkStatusField from '@/shared/lib/work-status/tauri-work-status-field';
import { type Operations, type ReadName, replyOf } from '@/shared/lib/atlas-client/call';

/** What the app rejects a read with whose deadline passed; `afterMs` is the pause that read asks for. */
export const lateRead = (afterMs = 60_000): OperationFailure => ({ code: 'deadline-passed', class: 'not-now', retry: { kind: 'after', afterMs } });

/** A mocked read that gives no answer for `ms` and is then refused as the app refuses a late one. */
export const lateAfter = (ms: number, afterMs?: number) => () => new Promise<never>((_, reject) => {
  setTimeout(() => reject(lateRead(afterMs)), ms);
});

/** A page's read of one operation, faked: `vi.fn<ReadOf<'work_status_read'>>()` takes only an answer Rust can give. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each wrapper takes its own arguments; the answer is what is held.
export type ReadOf<Name extends ReadName> = (...args: any[]) => Promise<Operations[Name]['output']>;

type Fakes = Record<string, (...args: never[]) => unknown>;
type Wrappers = typeof WorkStatus & typeof WorkStatusField;
type ValueOf<Name extends keyof Wrappers> = Wrappers[Name] extends (...args: never[]) => Promise<infer Answer> ? Extract<Answer, { kind: 'ok' }> extends { value: infer Value } ? Value : never : never;

/** Each `read` answers what its wrapper can; a bare `vi.fn()` could answer anything, so it does not fit. */
type Typed<T extends Fakes> = {
  [Name in keyof T]: Name extends `read${string}` & keyof Wrappers
    ? (0 extends 1 & ReturnType<T[Name]> ? { typeIt: 'vi.fn<ReadOf<operation>>()' } : (...args: never[]) => Promise<ValueOf<Name>>)
    : T[Name];
};

/** `fakes` as the wrappers hand their answers on: a fake read resolves or rejects as Rust does, and its caller gets the reply `call` makes of that. */
export const asReplies = <T extends Fakes>(fakes: T & Typed<T>): T =>
  Object.fromEntries(Object.entries<T[string]>(fakes).map(([name, fake]) => [
    name,
    name.startsWith('read') ? (...args: never[]) => replyOf((async () => fake(...args))()) : fake,
  ])) as T;
