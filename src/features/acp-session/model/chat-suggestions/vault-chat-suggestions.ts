import type { VaultDoc } from '@/entities/docs-vault';
import type { VaultHealthResult } from '@/entities/knowledge-graph';

import { chatSuggestions, type ChatSuggestion } from './chat-suggestions';
import {
  canonicalSlug,
  capabilitiesWithoutDependency,
  capabilitiesWithoutReadRule,
  codeShapedTitles,
} from './measured-facts';

export type ChatSuggestionSourceState = 'loading' | 'unbound' | 'bound' | 'unavailable' | 'no-projects';

/** The rules live in the pure `chat-suggestions.ts`; counts come from the same sources the map reads. `changedSource` is the map's own Git measurement, or null where not measured. */
export function vaultChatSuggestions(
  docs: readonly VaultDoc[],
  health: VaultHealthResult,
  sourceState: ChatSuggestionSourceState,
  changedSource: readonly string[] | null,
): ChatSuggestion[] {
  const slugByAddress = new Map(docs.map((doc) => [doc.slug, canonicalSlug(doc)]));
  return chatSuggestions({
    nodeCount: health.summary.nodes,
    sourceState,
    islands: health.islands.map((group) => group.map((slug) => slugByAddress.get(slug) ?? slug)),
    withoutReadRule: capabilitiesWithoutReadRule(docs),
    withoutDependency: capabilitiesWithoutDependency(docs),
    codeShaped: codeShapedTitles(docs),
    changedSource,
  });
}
