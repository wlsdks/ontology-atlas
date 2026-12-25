import { mergeConfig } from 'vitest/config';
import { BaseSequencer } from 'vitest/node';

import rootConfig from '../../../vitest.config.ts';

/** By name, so the file that leaves things behind runs before the one that looks for them. */
class ByName extends BaseSequencer {
  override async sort(files: Parameters<BaseSequencer['sort']>[0]) {
    return [...files].sort((a, b) => a.moduleId.localeCompare(b.moduleId));
  }
}

const PLANTED: Record<string, string> = {
  jsdom: 'tests/fixtures/shared-workers/*.fixture.tsx',
  'contract-node': 'tests/fixtures/shared-workers/zone.fixture.ts',
  'contract-node-isolated': 'tests/fixtures/shared-workers/zone.fixture.ts',
};

/** The real projects on the planted files alone, one after the other in one worker of each kind. */
export default (env: Parameters<typeof rootConfig>[0]) => {
  const config = rootConfig(env) as { test: { projects: Array<{ test: { name: string; include: string[]; globalSetup?: string[] } }> } };
  config.test.projects = config.test.projects.filter(({ test }) => Object.hasOwn(PLANTED, test.name));
  for (const { test } of config.test.projects) {
    test.include = [PLANTED[test.name]!];
    // The MCP program is no concern of these files.
    delete test.globalSetup;
  }
  return mergeConfig(config, { test: { maxWorkers: 1, sequence: { sequencer: ByName } } });
};
