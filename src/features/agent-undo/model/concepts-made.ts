import type { UndoChangedGroup } from '@/shared/lib/agent-undo';

export interface ConceptsMade {
  domains: number;
  capabilities: number;
  elements: number;
}

const KIND_FOLDER = /^(domains|capabilities|elements)\/[^/]+\.md$/;

/** Concept files the conversation's standing writes created, by kind folder; null when none. O(files). */
export function conceptsMade(groups: readonly UndoChangedGroup[]): ConceptsMade | null {
  const made: Record<keyof ConceptsMade, Set<string>> = { domains: new Set(), capabilities: new Set(), elements: new Set() };
  for (const group of groups) {
    if (group.undone) continue;
    for (const file of group.files) {
      const folder = file.change === 'created' ? KIND_FOLDER.exec(file.path)?.[1] : undefined;
      if (folder) made[folder as keyof ConceptsMade].add(file.path);
    }
  }
  const counts = { domains: made.domains.size, capabilities: made.capabilities.size, elements: made.elements.size };
  return counts.domains + counts.capabilities + counts.elements > 0 ? counts : null;
}
