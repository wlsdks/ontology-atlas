import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { repositoryFiles } from '../../helpers/repository-files';

/**
 * Starting an agent through the old protocol links the person's sign-in file into a folder of Atlas. No screen says so
 * any more, so no screen may start one: chats run the person's own program, which reads its own sign-in.
 */
const STARTS = /['"`]acp_(?:start|send|fix_agent_start)['"`]/;

describe('a sign-in file is linked nowhere without a word', () => {
  it('no page source asks the app to start an agent that way', () => {
    const sources = repositoryFiles('src').filter((path) => /\.tsx?$/.test(path) && !/\.test\.|\/contract\//.test(path));
    expect(sources.length).toBeGreaterThan(1000);
    expect(sources.filter((path) => STARTS.test(readFileSync(path, 'utf8')))).toEqual([]);
  });

  it('would find one', () => {
    expect(STARTS.test("await invoke('acp_start', {})")).toBe(true);
  });
});
