import { invoke } from '@tauri-apps/api/core';

import type { WorkStatusOperations } from '@/shared/contract/work-status';

/** Each domain's generated map joins here once. */
type Operations = WorkStatusOperations;

/** An input as a caller holds it: its lists may be read-only. */
type Sent<Input> = { readonly [Field in keyof Input]: Input[Field] extends Array<infer Item> ? readonly Item[] : Input[Field] };

/** Asks the app's catalogue by an operation's name. Rejects with the failure's code. */
export function call<Name extends keyof Operations>(name: Name, input: Sent<Operations[Name]['input']>): Promise<Operations[Name]['output']> {
  return invoke(name, input);
}
