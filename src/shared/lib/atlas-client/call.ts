import { invoke } from '@tauri-apps/api/core';

import type { OperationFailure } from '@/shared/contract/failure';
import type { WorkStatusOperations } from '@/shared/contract/work-status';

/** Each domain's generated map joins here once. */
type Operations = WorkStatusOperations;

/** An input as a caller holds it: its lists may be read-only. */
type Sent<Input> = { readonly [Field in keyof Input]: Input[Field] extends Array<infer Item> ? readonly Item[] : Input[Field] };

/** What became of an ask. A caller that forgets the failure does not compile. */
export type Reply<Value> = { kind: 'ok'; value: Value } | { kind: 'failed'; failure: OperationFailure };

/** `invoke` itself rejected: the app holds no operation of this name, or its reply could not cross. */
const BRIDGE_BROKEN: OperationFailure = { code: 'bridge-broken', class: 'defect', retry: { kind: 'never' } };

const isFailure = (refusal: unknown): refusal is OperationFailure =>
  typeof refusal === 'object' && refusal !== null && 'code' in refusal && 'retry' in refusal;

/** The value or the rejection of an operation, as the one reply its caller reads. Never rejects. */
export async function replyOf<Value>(answer: Promise<Value>): Promise<Reply<Value>> {
  try {
    return { kind: 'ok', value: await answer };
  } catch (refusal) {
    return { kind: 'failed', failure: isFailure(refusal) ? refusal : BRIDGE_BROKEN };
  }
}

/**
 * Asks the app's catalogue by an operation's name. The app log already holds the code of a failure
 * under that name, once until the operation answers again: report no code twice.
 */
export function call<Name extends keyof Operations>(name: Name, input: Sent<Operations[Name]['input']>): Promise<Reply<Operations[Name]['output']>> {
  return replyOf(invoke(name, input));
}
