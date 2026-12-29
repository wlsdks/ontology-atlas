import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DESTINATION_IDS } from '@/shared/config/destinations';

type Screen = (typeof DESTINATION_IDS)[number];

/** The concept of this repository's own map that says what each rail screen is for. */
const CONCEPT_OF: Record<Screen, string> = {
  teach: 'capabilities/organization-folder',
  today: 'capabilities/organization-folder',
  organizationMap: 'capabilities/organization-folder',
  flow: 'capabilities/organization-folder',
  organization: 'capabilities/organization-folder',
  measures: 'capabilities/organization-folder',
  deliverables: 'capabilities/organization-folder',
  forYou: 'capabilities/decision-queue',
  map: 'capabilities/ontology-map',
  architecture: 'capabilities/repository-harness-view',
  library: 'capabilities/library-workspace',
  automations: 'capabilities/scheduled-automations',
  projects: 'capabilities/ontology-map',
  agents: 'capabilities/agent-connector-setup',
  atlasHand: 'capabilities/mac-app-use',
  myConstellation: 'capabilities/growth-with-agents',
  changes: 'capabilities/change-review',
  git: 'capabilities/repository-source-control',
  workStatus: 'capabilities/agent-session-monitor',
  thisComputer: 'capabilities/agent-session-monitor',
  tickets: 'capabilities/work-tickets',
};

const documentOf = (slug: string) => join(process.cwd(), 'docs/ontology', `${slug}.md`);

describe('every rail screen has a concept on this repository’s map', () => {
  it.each(DESTINATION_IDS)('%s', (screen) => {
    const slug = CONCEPT_OF[screen];
    expect(slug, `Add the concept for the "${screen}" screen with /ontology-sync, then name it here`).toBeDefined();
    expect(existsSync(documentOf(slug)), `docs/ontology/${slug}.md is gone: name the concept that took over "${screen}"`).toBe(true);
    expect(readFileSync(documentOf(slug), 'utf8')).toMatch(/^kind: capability$/m);
  });
});
