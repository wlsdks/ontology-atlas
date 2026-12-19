#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const USAGE = 'Usage: pnpm brief:new -- --slug=<slug> --owns=<path,...> [--read=<path,...>] [--budget=<text>] [--port|--no-server]';

const list = (value) => value.split(',').map((item) => item.trim()).filter(Boolean);

export function parseArgs(argv) {
  const options = { slug: '', owns: [], read: [], budget: '', port: false };
  for (const arg of argv) {
    if (arg === '--') continue;
    if (arg === '--port') options.port = true;
    else if (arg === '--no-server') options.port = false;
    else if (arg.startsWith('--slug=')) options.slug = arg.slice(7);
    else if (arg.startsWith('--owns=')) options.owns = list(arg.slice(7));
    else if (arg.startsWith('--read=')) options.read = list(arg.slice(7));
    else if (arg === '--path=integration') continue;
    else if (arg.startsWith('--path=')) throw new Error('every slice merges into the lead\'s integration branch; --path=train is retired');
    else if (arg.startsWith('--budget=')) options.budget = arg.slice(9);
    else throw new Error(`unknown option ${arg}`);
  }
  if (!options.slug || options.owns.length === 0) throw new Error('--slug and --owns are required');
  return options;
}

export function suggestedChecks(paths, { cwd = process.cwd() } = {}) {
  const result = spawnSync(process.execPath, ['scripts/ci/suggest-focused-checks.mjs', '--', '--slice', ...paths], { cwd, encoding: 'utf8' });
  if (result.status !== 0) return [];
  return String(result.stdout)
    .split('\n')
    .filter((line) => /^ {2}\S/.test(line))
    .map((line) => line.trim().split(/\s+#\s/)[0].trim());
}

export function renderBrief({ slug, owns, read, budget, port, checks }) {
  const portLine = port
    ? 'Servers may run. Set no port: Playwright takes 3110/3111 (static) or 3100 (dev), or a free pair no other checkout holds when another one has them, and `pnpm ui:look` picks its own. Add `PLAYWRIGHT_STATIC=1` when proof must cover the exported build, also for `pnpm checks:changed`. Stop every server you start.'
    : 'No server may run.';
  const landing = `Commit on branch \`${slug}\` in its own worktree; do not push and open no pull request. The lead merges it into the integration branch with \`--no-ff\` as soon as it returns; never squash, rebase or cherry-pick.`;
  const checkLines = checks.length ? checks.map((command) => `   - \`${command}\``) : ['   - (no focused check suggested)'];
  return [
    `# Brief: ${slug}`,
    '',
    `1. Port: ${portLine}`,
    `2. Owned files: ${owns.map((p) => `\`${p}\``).join(', ')}; everything else is read-only. If the slice adds modules loaded at runtime (glob, readdir, dynamic import), it also owns \`scripts/quality/dead-code/\`.`,
    '3. No `git stash`, no `git add -A`, and no worktree deletion; the lead cleans up.',
    '4. Scratch: your session scratchpad only; never ~/scratch or the repository.',
    '5. Checks that must stay green:',
    ...checkLines,
    '   While editing, run only what answers in seconds (the touched tests, `tsc` or `cargo check -p <crate>` and that crate\'s tests).',
    '   When the work is finished, run `pnpm checks:changed -- --run --slice` once. After a small fix, rerun only what failed. Once the lead has merged the slice, do not run slice checks again.',
    '   The slow steps that run leaves out (browser specs, builds, test:contracts and the others it names) run once, in the lead\'s `pnpm integration:pr`. You may run by name a browser spec that proves your own behaviour. Quote every command exactly as run.',
    `6. Primary sources: ${read.length ? read.map((p) => `\`${p}\``).join(', ') : 'the owned files'}.`,
    `7. Merge: ${landing}`,
    `8. Budget: ${budget || 'none'}.`,
    '9. Work longer than an hour: before the finishing checks, send the lead three lines (what now works, the choices you made that this brief did not name, what is open), then go on without waiting.',
    '10. Report also what was hard though it worked: a command that misled you or was slow, a rule that did not fit, context you loaded and did not need. `None` is an answer.',
    '',
    '## Task',
    '',
    '',
  ].join('\n');
}

export async function main({ argv = process.argv.slice(2), stdout = process.stdout, stderr = process.stderr, cwd = process.cwd(), checks = suggestedChecks } = {}) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    stderr.write(`[brief-new] ${error.message}\n${USAGE}\n`);
    return 1;
  }
  stdout.write(renderBrief({ ...options, checks: checks(options.owns, { cwd }) }));
  return 0;
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
