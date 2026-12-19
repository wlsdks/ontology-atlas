import type { VaultIndexState } from './tauri-vault-index';

/**
 * What became of looking for the query, as typed, inside documents. Only `answered` by a `ready`
 * index supports "nothing matches"; `unsearchedText` names what to say of every other one.
 */
export type TextSearch =
  | { kind: 'not-asked' }
  | { kind: 'asking' }
  | { kind: 'refused' }
  | { kind: 'answered'; index: VaultIndexState };

/** The `searchReach` sentence for text that was not searched; `null` when it all was, or no answer is due. */
export function unsearchedText(text: TextSearch) {
  if (text.kind === 'refused') return 'refused';
  if (text.kind !== 'answered' || text.index === 'ready') return null;
  return text.index === 'absent' ? 'building' : text.index;
}
