import { describe, expect, it } from 'vitest';

import { beginMappingRun } from '../model/mapping-run';
import { mappingCounts } from './use-mapping-run-copy';

const runAt = (mapped: number, total: number) => beginMappingRun({
  id: 1, folder: '/vaults/launch', folderName: 'launch', project: 'launch', agent: 'Claude Agent',
  figures: { abilitiesUncovered: total - mapped, abilitiesTotal: total }, startedAt: 0,
});

describe('the mapping card\'s counts', () => {
  it('states 29 of 50 as 58% and 2 of 3 as 67%, as the MCP does', () => {
    expect(mappingCounts(runAt(29, 50))).toEqual({ mapped: 29, total: 50, percent: 58 });
    expect(mappingCounts(runAt(2, 3))?.percent).toBe(67);
  });

  it('never states 100% while one ability is off the map', () => {
    expect(mappingCounts(runAt(999, 1000))?.percent).toBe(99);
  });
});
