import { invoke } from '@tauri-apps/api/core';

import type { DoorCode, OperationFailure } from '@/shared/contract/failure';
import type { WorkStatusOperations } from '@/shared/contract/work-status';
import type { GrayAreaOperations } from '@/shared/contract/gray-area';
import type { GitOperations } from '@/shared/contract/git';
import type { VaultOperations } from '@/shared/contract/vault';
import { endLastingFailure, reportLastingFailure } from '@/shared/lib/failures/report-webview-error';

/** Each domain's generated map joins here once. The map of a feature that can leave whole joins it from its own folder. */
export interface Operations extends WorkStatusOperations, GrayAreaOperations, GitOperations, VaultOperations {}

/** The operations that change something: they are pressed (`press.ts`) and have no output. */
export type ActName = { [Name in keyof Operations]: Operations[Name] extends { kind: 'act' } ? Name : never }[keyof Operations];
export type ReadName = Exclude<keyof Operations, ActName>;

/** An input as a caller holds it: its lists may be read-only. */
export type Sent<Input> = { readonly [Field in keyof Input]: Input[Field] extends Array<infer Item> ? readonly Item[] : Input[Field] };

/** What any ask can fail with: a code of Rust's dispatcher, or the one the page makes below. */
export type SharedCode = DoorCode | 'bridge-broken';

/** A failure by its closed set of codes. */
export type Failed<Code extends string = SharedCode> = OperationFailure & { code: Code };

/**
 * What became of an ask. A caller cannot use the value without asking whether it failed. An
 * operation with codes of its own does not fit `Reply<Value>`: name them, `Operations[Name]['code']`.
 */
export type Reply<Value, Code extends string = SharedCode> = { kind: 'ok'; value: Value } | { kind: 'failed'; failure: Failed<Code> };

/** `invoke` itself rejected: the app holds no operation of this name, or its reply could not cross. */
const BRIDGE_BROKEN: Failed<'bridge-broken'> = { code: 'bridge-broken', class: 'defect', retry: { kind: 'never' } };

/** The app's Rust and this page are one build, so a refusal of its shape has a code the page knows. */
const isFailure = <Code extends string>(refusal: unknown): refusal is Failed<Code> =>
  typeof refusal === 'object' && refusal !== null && 'code' in refusal && 'retry' in refusal;

/** The value or the rejection of an operation, as the one reply its caller reads. Never rejects. */
export async function replyOf<Value, Code extends string = SharedCode>(answer: Promise<Value>): Promise<Reply<Value, Code | SharedCode>> {
  try {
    return { kind: 'ok', value: await answer };
  } catch (refusal) {
    return { kind: 'failed', failure: isFailure<Code>(refusal) ? refusal : BRIDGE_BROKEN };
  }
}

/** Sends one ask of an act; `press.ts` holds the two there are. */
export const sendAct = <Value, Code extends string>(name: ActName, ask: Record<string, unknown>) => replyOf<Value, Code>(invoke<Value>(name, ask));

/**
 * Asks the app's catalogue by an operation's name. The app log already holds the code of a failure
 * under that name, once until the operation answers again: report no code twice. Only a call Rust
 * never heard is written from here, as often and by its name alone.
 */
export async function call<Name extends ReadName>(
  name: Name,
  input: Sent<Operations[Name]['input']>,
): Promise<Reply<Operations[Name]['output'], Operations[Name]['code'] | SharedCode>> {
  const reply = await replyOf<Operations[Name]['output'], Operations[Name]['code']>(invoke(name, input));
  if (reply.kind === 'failed' && reply.failure === BRIDGE_BROKEN) reportLastingFailure(name, `${BRIDGE_BROKEN.code}: ${name}`);
  else endLastingFailure(name);
  return reply;
}
