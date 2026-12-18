import type { VaultDoc } from '@/entities/docs-vault';
import type { FolderHealthAnswer } from '@/shared/lib/open-vault/graph-protocol';

import { chatSuggestions, type ChatSuggestion } from './chat-suggestions';
import {
  canonicalSlug,
  capabilitiesWithoutDependency,
  capabilitiesWithoutReadRule,
  codeShapedTitles,
} from './measured-facts';

export type ChatSuggestionSourceState = 'loading' | 'unbound' | 'bound' | 'unavailable' | 'no-projects';

/** What the suggestions read of the folder's health. */
export type SuggestionHealth = Pick<FolderHealthAnswer, 'checks' | 'islands'>;

/** The rules live in the pure `chat-suggestions.ts`; counts come from the same sources the map reads. `changedSource` is the map's own Git measurement, or null where not measured. */
export function vaultChatSuggestions(
  docs: readonly VaultDoc[],
  health: SuggestionHealth,
  sourceState: ChatSuggestionSourceState,
  changedSource: readonly string[] | null,
): ChatSuggestion[] {
  const slugByAddress = new Map(docs.map((doc) => [doc.slug, canonicalSlug(doc)]));
  return chatSuggestions({
    nodeCount: health.checks.find((check) => check.id === 'vault_present')?.count ?? 0,
    sourceState,
    islands: health.islands.map((group) => group.map((slug) => slugByAddress.get(slug) ?? slug)),
    withoutReadRule: capabilitiesWithoutReadRule(docs),
    withoutDependency: capabilitiesWithoutDependency(docs),
    codeShaped: codeShapedTitles(docs),
    changedSource,
  });
}
