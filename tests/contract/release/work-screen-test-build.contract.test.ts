import { execFileSync } from 'node:child_process';

import { describe, expect, it } from 'vitest';

const filesNaming = (text: string, ...paths: string[]) =>
  execFileSync('git', ['grep', '-l', '--untracked', '-F', text, '--', ...paths], { encoding: 'utf8' }).trim().split('\n').sort();

/** The other half is `scripts/desktop/check-app-folder.mjs`, which reads the built folder. */
describe('the Work screen before it takes the place of Monitor', () => {
  it('is reached only behind the build variable', () => {
    expect(filesNaming('work/WorkScreen', 'src')).toEqual(['src/views/work-status/ui/WorkStatusPage.tsx']);
    expect(filesNaming("import.meta.env.ATLAS_PUBLIC_WORK_SCREEN === 'on' ? lazy(() => import('./work/WorkScreen'))", 'src')).toHaveLength(1);
  });

  it('is asked for by no workflow, script or setting of the app', () => {
    expect(filesNaming('ATLAS_PUBLIC_WORK_SCREEN', '.github', 'scripts', 'package.json', 'src-tauri', '*.env*', 'vite.config.ts')).toEqual([
      'scripts/desktop/check-app-folder.mjs',
      'scripts/desktop/check-app-folder.test.mjs',
      'vite.config.ts',
    ]);
  });
});
