import { invoke } from '@tauri-apps/api/core';

import type { OperationFailure } from '@/shared/contract/failure';
import type { WorkStatusOperations } from '@/shared/contract/work-status';
import type { GrayAreaOperations } from '@/shared/contract/gray-area';
import type { VaultOperations } from '@/shared/contract/vault';
import { endLastingFailure, reportLastingFailure } from '@/shared/lib/failures/report-webview-error';

/** Each domain's generated map joins here once. */
type Operations = WorkStatusOperations & GrayAreaOperations & VaultOperations;

/** An input as a caller holds it: its lists may be read-only. */
type Sent<Input> = { readonly [Field in keyof Input]: Input[Field] extends Array<infer Item> ? readonly Item[] : Input[Field] };

/** What became of an ask. A caller cannot use the value without asking whether it failed. */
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
 * under that name, once until the operation answers again: report no code twice. Only a call Rust
 * never heard is written from here, as often and by its name alone.
 */
export async function call<Name extends keyof Operations>(name: Name, input: Sent<Operations[Name]['input']>): Promise<Reply<Operations[Name]['output']>> {
  const reply = await replyOf(invoke<Operations[Name]['output']>(name, input));
  if (reply.kind === 'failed' && reply.failure === BRIDGE_BROKEN) reportLastingFailure(name, `${BRIDGE_BROKEN.code}: ${name}`);
  else endLastingFailure(name);
  return reply;
}
