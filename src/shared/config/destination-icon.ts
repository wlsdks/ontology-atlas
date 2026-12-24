import type { AtlasIconName } from '@/shared/ui/atlas-icon/atlas-glyphs';

import type { DestinationId } from './destinations';

/**
 * Each destination's drawing, so the rail, the bottom tab bar and the settings doors show one
 * icon per place. An organization folder's Map is the same word as a code folder's Map and the two
 * never share a rail, so they share a drawing; Ontology, MCP and Unverified open inside Wiki, Agents
 * and Review.
 */
export const DESTINATION_ICON: Record<DestinationId, AtlasIconName> = {
  teach: 'teach',
  today: 'today',
  organizationMap: 'map',
  flow: 'flow',
  organization: 'organization',
  measures: 'measures',
  deliverables: 'deliverables',
  forYou: 'forYou',
  map: 'map',
  architecture: 'harness',
  docs: 'wiki',
  library: 'wiki',
  automations: 'automations',
  projects: 'overview',
  agents: 'agents',
  mcp: 'agents',
  changes: 'merged',
  unverified: 'merged',
  git: 'git',
  workStatus: 'workshop',
};
