import { mergeConfig } from 'vitest/config';
import { BaseSequencer } from 'vitest/node';

import rootConfig from '../../../vitest.config.ts';

/** By name, so the file that leaves things behind runs before the one that looks for them. */
class ByName extends BaseSequencer {
  override async sort(files: Parameters<BaseSequencer['sort']>[0]) {
    return [...files].sort((a, b) => a.moduleId.localeCompare(b.moduleId));
  }
}

/** The real `jsdom` project on the two planted files alone, one after the other in one worker. */
export default (env: Parameters<typeof rootConfig>[0]) => {
  const config = rootConfig(env) as { test: { projects: Array<{ test: { name: string; include: string[] } }> } };
  const page = config.test.projects.find((project) => project.test.name === 'jsdom')!;
  page.test.include = ['tests/fixtures/page-leaks/*.fixture.tsx'];
  config.test.projects = [page];
  return mergeConfig(config, { test: { maxWorkers: 1, sequence: { sequencer: ByName } } });
};
