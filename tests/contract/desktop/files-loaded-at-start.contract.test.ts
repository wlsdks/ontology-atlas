import { describe, expect, it } from 'vitest';

import { filesLoadedAtStart, preloadWithoutFilesLoadedAtStart } from '../../../scripts/vite/files-loaded-at-start';

const bundle = {
  'index.js': { type: 'chunk', isEntry: true, imports: ['shell.js'] },
  'shell.js': { type: 'chunk', imports: ['react.js', 'index.js'] },
  'react.js': { type: 'chunk', imports: [] },
  'work.js': { type: 'chunk', imports: ['react.js', 'terminal.js'] },
  'terminal.js': { type: 'chunk', imports: [] },
  'app.css': { type: 'asset' },
} as const;

describe('files a screen is asked to fetch along with it', () => {
  it('counts what the entry imports at any depth as loaded, and nothing a screen brings', () => {
    expect([...filesLoadedAtStart(bundle)].toSorted()).toEqual(['index.js', 'react.js', 'shell.js']);
  });

  it('leaves loaded files out of a script’s list and keeps every other one', () => {
    const { plugin, resolveDependencies } = preloadWithoutFilesLoadedAtStart();
    (plugin.generateBundle as unknown as (options: object, built: typeof bundle) => void)({}, bundle);
    const files = ['work.js', 'react.js', 'terminal.js'];

    expect(resolveDependencies('work.js', files, { hostType: 'js' })).toEqual(['work.js', 'terminal.js']);
    expect(resolveDependencies('work.js', files, { hostType: 'html' })).toEqual(files);
  });
});
