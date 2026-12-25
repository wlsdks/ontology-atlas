import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

import { describe, expect, it } from 'vitest';

const filesNaming = (text: string, ...paths: string[]) =>
  execFileSync('git', ['grep', '-l', '--untracked', '-F', text, '--', ...paths], { encoding: 'utf8' }).trim().split('\n').filter((file) => !/\.test\.tsx?$/.test(file)).sort();

/** The other half is `scripts/desktop/check-app-folder.mjs`, which reads the built folder. */
describe('the window that asks which projects to open, before tasks can be started in each', () => {
  it('is reached only behind the build variable', () => {
    expect(filesNaming('PickedProjectsWindow', 'src')).toEqual([
      'src/app/providers/AppShell.tsx',
      'src/views/pick-projects/index.ts',
      'src/views/pick-projects/ui/PickedProjectsWindow.tsx',
    ]);
    expect(filesNaming('import("@/views/pick-projects")', 'src')).toEqual(['src/app/providers/AppShell.tsx']);
    expect(readFileSync('src/app/providers/AppShell.tsx', 'utf8')).toMatch(/import\.meta\.env\.ATLAS_PUBLIC_SEVERAL_PROJECTS === "on"\s+\? import\("@\/views\/pick-projects"\)/u);
    expect(filesNaming('pickProjectsFolder(', 'src/entities', 'src/features', 'src/views', 'src/widgets', 'src/app')).toEqual(['src/entities/vault-session/model/local-vault/use-vault-choice.ts']);
  });

  it('is asked for by no workflow, script or setting of the app', () => {
    expect(filesNaming('ATLAS_PUBLIC_SEVERAL_PROJECTS', '.github', 'scripts', 'package.json', 'src-tauri', '*.env*', 'vite.config.ts')).toEqual([
      'scripts/desktop/check-app-folder.mjs',
      'scripts/desktop/check-app-folder.test.mjs',
      'vite.config.ts',
    ]);
  });
});
