import { describe, expect, it } from 'vitest';

import type { RoundPlaceService } from '@/entities/library-round';

import { buildServiceRoundBrief } from './service-round-brief';

const confluence: RoundPlaceService = {
  kind: 'service',
  connectorId: 'c1',
  connectorName: 'confluence',
  location: 'ENG space',
  query: 'pages changed in the last 24 hours in space ENG',
};

const base = {
  places: [confluence],
  vaultRoot: '/Users/probe/Ontology Atlas/launch',
  knownSources: ['sources/eng-onboarding.md', 'sources/release-plan.md'],
  compileBrief: 'COMPILE RULES HERE',
  now: new Date('2026-09-17T09:00:00.123Z'),
};

describe('service round brief', () => {
  it('names the connector, the folder, and every known source', () => {
    const brief = buildServiceRoundBrief(base);
    expect(brief).toContain('attached as "confluence"');
    expect(brief).toContain('relative to `/Users/probe/Ontology Atlas/launch`');
    expect(brief).toContain('- `sources/eng-onboarding.md`');
    expect(brief).toContain('- `sources/release-plan.md`');
  });

  it('carries the compile rules and the time a refreshed source records', () => {
    const brief = buildServiceRoundBrief({ ...base, limit: 5 });
    expect(brief).toContain('COMPILE RULES HERE');
    expect(brief).toContain('fetched_at (2026-09-17T09:00:00Z)');
  });

  it('with no compile brief it still names the template', () => {
    const brief = buildServiceRoundBrief({
      ...base,
      places: [{ ...confluence, query: '   ' }],
      compileBrief: null,
    });
    expect(brief).not.toContain('COMPILE RULES HERE');
    expect(brief).toContain('wiki/_template.md');
  });

  it('gives each place its own line with its own location and query, inside one turn', () => {
    /* One agent turn per pass, so all places go in one brief. */
    const brief = buildServiceRoundBrief({
      ...base,
      places: [
        { kind: 'service', connectorId: 'c2', connectorName: 'slack', location: '#release-room', query: 'today' },
        confluence,
      ],
    });
    expect(brief).toContain('slack (#release-room) and confluence (ENG space)');
    expect(brief).toContain('1. slack, limited to #release-room: search for today.');
    expect(brief).toContain('2. confluence, limited to ENG space: search for pages changed in the last 24 hours in space ENG.');
  });

  it('names the folders the vault place limits the pass to', () => {
    const brief = buildServiceRoundBrief({ ...base, vaultPaths: ['wiki/releases'] });
    expect(brief).toContain('wiki/releases');
  });

  it('states the boundary the standing scope enforces', () => {
    const brief = buildServiceRoundBrief(base);
    expect(brief).toContain('outside sources/ and wiki/');
    expect(brief).toContain('Do not modify the ontology');
    expect(brief).toContain('wiki/answers/');
    expect(brief).toContain('Do not call a connector this round did not name');
  });

  it('says so when nothing has been brought in yet', () => {
    expect(buildServiceRoundBrief({ ...base, knownSources: [] })).toContain('- (none yet)');
  });
});
