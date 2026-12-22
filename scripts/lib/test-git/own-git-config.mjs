/**
 * Import this in a test that makes a Git repository. The reader's own settings (signed commits,
 * `merge.conflictStyle`, a global ignore file) otherwise decide the test's verdict, and under a Git
 * hook the exported `GIT_DIR` points its commands at the real repository. It also names the author,
 * so a repository needs no `git config` of its own.
 */
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CONFIG = fileURLToPath(new URL('./gitconfig', import.meta.url));

for (const key of Object.keys(process.env)) if (key.startsWith('GIT_')) delete process.env[key];
process.env.GIT_CONFIG_GLOBAL = CONFIG;
process.env.GIT_CONFIG_NOSYSTEM = '1';

/** For a script that drops every GIT_* variable: its own Git reads the home folder, so this process gets one of its own. */
export function giveOwnGitHome() {
  const home = mkdtempSync(join(tmpdir(), 'atlas-git-home-'));
  copyFileSync(CONFIG, join(home, '.gitconfig'));
  process.env.HOME = home;
  process.on('exit', () => rmSync(home, { recursive: true, force: true }));
}
