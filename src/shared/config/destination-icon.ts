import type { AtlasIconName } from '@/shared/ui/atlas-icon/atlas-glyphs';

import type { DestinationId } from './destinations';

/**
 * Each destination's drawing, so the rail, the bottom tab bar and the settings doors show one
 * icon per place. An organization folder's Map is the same word as a code folder's Map and the two
 * never share a rail, so they share a drawing, as For you and Today do; Ontology and MCP open inside Wiki and Agents.
 */
export const DESTINATION_ICON: Record<DestinationId, AtlasIconName> = {
  today: 'today',
  organizationMap: 'map',
  flow: 'flow',
  organization: 'organization',
  measures: 'measures',
  deliverables: 'deliverables',
  // Today is an organization folder's For you, and the two never share a rail.
  forYou: 'today',
  map: 'map',
  architecture: 'harness',
  docs: 'wiki',
  library: 'wiki',
  unknowns: 'unknowns',
  automations: 'automations',
  projects: 'overview',
  agents: 'agents',
  mcp: 'agents',
  changes: 'merged',
  git: 'git',
  workStatus: 'workshop',
};
