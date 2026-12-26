#!/usr/bin/env node
/**
 * Runs the page's tests as if `IS_CLAUDE_IN_TERMINAL` were on, so that the code behind it stays whole
 * while it is off. `protocol-only-tests.json` names the tests left out:
 * `files` have promises that no test holds over the talk yet, `goWithAcp` have none that outlive the protocol.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ON = 'tests/helpers/claude-in-terminal-on.ts';
/** Fewer files means that the switch is no longer found, not that the page is whole. */
const FEWEST_FILES = 100;

const { files: unproven, goWithAcp } = JSON.parse(readFileSync(new URL('../data/protocol-only-tests.json', import.meta.url), 'utf8'));
const files = [...unproven, ...goWithAcp];
const gone = files.filter((file) => !existsSync(file));
if (gone.length > 0) {
  console.error(`scripts/data/protocol-only-tests.json names files that are gone:\n${gone.join('\n')}`);
  process.exit(1);
}

const folder = mkdtempSync(join(tmpdir(), 'panels-on-terminal-'));
const report = join(folder, 'report.json');
try {
  const { status } = spawnSync('pnpm', [
    'exec', 'vitest', 'related', '--run', '--exclude=tests/contract/**', ...files.map((file) => `--exclude=${file}`),
    '--reporter=default', '--reporter=json', `--outputFile=${report}`, ON,
  ], { stdio: 'inherit', env: { ...process.env, ATLAS_PANELS_ON_TERMINAL: '1', ATLAS_RUN_EVERY_TEST: '1' } });
  if (status !== 0) process.exitCode = status ?? 1;
  else {
    const ran = JSON.parse(readFileSync(report, 'utf8')).testResults.length;
    if (ran < FEWEST_FILES) {
      console.error(`Only ${ran} test files reach ${ON}; at least ${FEWEST_FILES} do while the switch is there.`);
      process.exitCode = 1;
    }
  }
} finally {
  rmSync(folder, { recursive: true, force: true });
}
