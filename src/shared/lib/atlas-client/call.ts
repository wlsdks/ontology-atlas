import { invoke, type InvokeArgs } from '@tauri-apps/api/core';

import type { DoorCode, OperationFailure } from '@/shared/contract/failure';
import type { WorkStatusOperations } from '@/shared/contract/work-status';
import type { GrayAreaOperations } from '@/shared/contract/gray-area';
import type { DocumentRecheckOperations } from '@/shared/contract/document-recheck';
import type { GitOperations } from '@/shared/contract/git';
import type { GitHistoryOperations } from '@/shared/contract/git-history';
import type { VaultOperations } from '@/shared/contract/vault';
import type { OrganizationOperations } from '@/shared/contract/organization';
import type { ConversationsOperations } from '@/shared/contract/conversations';
import type { CutOffActsOperations } from '@/shared/contract/cut-off-acts';
import type { WorkChangesOperations } from '@/shared/contract/work-changes';
import type { ProjectsFolderOperations } from '@/shared/contract/projects-folder';
import type { OpensWithMacOperations } from '@/shared/contract/opens-with-mac';
import { endLastingFailure, reportLastingFailure } from '@/shared/lib/failures/report-webview-error';

/** Each domain's generated map joins here once. The map of a feature that can leave whole joins it from its own folder. */
export interface Operations extends WorkStatusOperations, GrayAreaOperations, GitOperations, DocumentRecheckOperations, GitHistoryOperations, VaultOperations, ConversationsOperations, CutOffActsOperations, OrganizationOperations, WorkChangesOperations, ProjectsFolderOperations, OpensWithMacOperations {}

/** Empty here: the wrapper of each domain adds its generated map of acts (`declare module`). */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- each domain adds to it
export interface Acts {}

/** Empty here: each domain adds its generated map of streams. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- each domain adds to it
export interface Streams {}

/** An input as a caller holds it: its lists may be read-only. */
export type Sent<Input> = { readonly [Field in keyof Input]: Input[Field] extends Array<infer Item> ? readonly Item[] : Input[Field] };

/** What any ask can fail with: a code of Rust's dispatcher, or the one the page makes below. */
export type SharedCode = DoorCode | 'bridge-broken';

/** A failure by its closed set of codes. `requestId` is in the logs too, and absent of an ask Rust never heard. */
export type Failed<Code extends string = SharedCode> = OperationFailure & { code: Code; requestId?: string };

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

/**
 * One call of the app's catalogue. The app log already holds the code of a failure under that name,
 * once until the operation answers again: report no code twice. Only a call Rust never heard is
 * written from here, as often and by its name alone.
 */
export async function ask<Value, Code extends string>(name: string, sent: InvokeArgs): Promise<Reply<Value, Code | SharedCode>> {
  const reply = await replyOf<Value, Code>(invoke(name, sent));
  if (reply.kind === 'failed' && reply.failure === BRIDGE_BROKEN) reportLastingFailure(name, `${BRIDGE_BROKEN.code}: ${name}`);
  else endLastingFailure(name);
  return reply;
}

/** Asks an operation, which changes nothing, by its name. */
export async function call<Name extends keyof Operations>(
  name: Name,
  input: Sent<Operations[Name]['input']>,
): Promise<Reply<Operations[Name]['output'], Operations[Name]['code'] | SharedCode>> {
  return ask<Operations[Name]['output'], Operations[Name]['code']>(name, input);
}
