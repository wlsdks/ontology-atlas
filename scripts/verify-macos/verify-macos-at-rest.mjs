#!/usr/bin/env node
// Opens a built app out of sight, closes its window and requires the first row of the budget in
// docs/specs/2026-12-25-atlas-at-rest.md of what stays: one process, no WebKit, 60 MB, 0.1% of a core,
// one wakeup a second. Exits 1 over a limit, or when no page was ever seen to go.
// Usage: node scripts/verify-macos/verify-macos-at-rest.mjs <app> [--settle=<s>] [--read=<s>]
// The app keeps its own identifier, so a second one would hand over to an Atlas a person has open: with one
// running, nothing is started. On a person's Mac, `pnpm perf:app-open -- --rest --closed` measures a
// copy of its own instead.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { resolveMacosExecutable } from '../lib/macos-release-names.mjs';
import { names } from '../lib/verify-macos/context.mjs';
import { readBundleIdentifier } from '../lib/verify-macos/process-lock.mjs';
import { measureAtRest } from '../perf/lib/at-rest.mjs';
import { prepareVault } from '../perf/lib/vaults.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { settle: { type: 'string', default: '180' }, read: { type: 'string', default: '300' } },
});
const settleS = Number(values.settle);
const measureS = Number(values.read);
if (positionals.length !== 1 || !(settleS >= 0) || !(measureS >= 10)) {
  console.error('Usage: verify-macos-at-rest.mjs <app> [--settle=<s>] [--read=<s, at least 10>]');
  process.exit(2);
}
const bundle = realpathSync(resolve(positionals[0]));
const executable = resolveMacosExecutable(bundle, names);
const running = spawnSync('/usr/bin/pgrep', ['-x', basename(executable)], { encoding: 'utf8' });
if (running.stdout.trim()) {
  console.error(`An Atlas runs already (process ${running.stdout.trim().split('\n').join(', ')}); quit it first.`);
  process.exit(2);
}

const home = mkdtempSync(join(realpathSync(tmpdir()), 'atlas-at-rest-'));
let child = null;
let over;
try {
  over = await measureAtRest({
    app: { bundle, executable },
    identifier: readBundleIdentifier(bundle),
    home,
    vault: prepareVault(2000, 'key'),
    state: 'closed',
    settleS,
    measureS,
    started: (app) => {
      child = app;
    },
  });
} finally {
  child?.kill('SIGKILL');
  rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
if (over.length > 0) {
  console.error(`Atlas costs too much with its window closed: ${over.map((row) => row.id).join(', ')} over the limit in scripts/perf/budgets.json.`);
  process.exit(1);
}
