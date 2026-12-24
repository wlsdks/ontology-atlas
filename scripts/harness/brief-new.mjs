#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { basename, dirname, join, resolve } from 'node:path';

import { rules as securityRules } from '../lib/check-rules/security.mjs';

export const USAGE = 'Usage: pnpm brief:new -- --slug=<slug> --owns=<path,...> [--branch=<name>] [--worktree=<path>] [--read=<path,...>] [--budget=<text>] [--port|--no-server]';

const list = (value) => value.split(',').map((item) => item.trim()).filter(Boolean);

export function parseArgs(argv) {
  const options = { slug: '', branch: '', worktree: '', owns: [], read: [], budget: '', port: false };
  for (const arg of argv) {
    if (arg === '--') continue;
    if (arg === '--port') options.port = true;
    else if (arg === '--no-server') options.port = false;
    else if (arg.startsWith('--slug=')) options.slug = arg.slice(7);
    else if (arg.startsWith('--owns=')) options.owns = list(arg.slice(7));
    else if (arg.startsWith('--branch=')) options.branch = arg.slice(9);
    else if (arg.startsWith('--worktree=')) options.worktree = arg.slice(11);
    else if (arg.startsWith('--read=')) options.read = list(arg.slice(7));
    else if (arg === '--path=integration') continue;
    else if (arg.startsWith('--path=')) throw new Error('every slice merges into the lead\'s integration branch; --path=train is retired');
    else if (arg.startsWith('--budget=')) options.budget = arg.slice(9);
    else throw new Error(`unknown option ${arg}`);
  }
  if (!options.slug || options.owns.length === 0) throw new Error('--slug and --owns are required');
  options.branch ||= options.slug;
  return options;
}

/** The main worktree other sessions share: the first entry of `git worktree list`. */
function sharedCheckout({ cwd = process.cwd() } = {}) {
  const result = spawnSync('git', ['worktree', 'list', '--porcelain'], { cwd, encoding: 'utf8' });
  if (result.status !== 0) return '';
  return /^worktree (.+)$/m.exec(String(result.stdout))?.[1] ?? '';
}

/** The writer's own worktree: the given path, or a sibling of the shared checkout named for the slug. */
function writerWorktree({ slug, worktree, shared }) {
  if (!worktree && !shared) throw new Error('cannot find the shared checkout; pass --worktree=<path>');
  const path = resolve(worktree || join(dirname(shared), `${basename(shared)}-${slug.replace(/[^A-Za-z0-9._-]+/g, '-')}`));
  if (shared && path === resolve(shared)) throw new Error(`--worktree is the shared checkout ${shared}; a writer works only in its own worktree`);
  return path;
}

export function suggestedChecks(paths, { cwd = process.cwd() } = {}) {
  const result = spawnSync(process.execPath, ['scripts/ci/suggest-focused-checks.mjs', '--', '--slice', ...paths], { cwd, encoding: 'utf8' });
  if (result.status !== 0) return [];
  return String(result.stdout)
    .split('\n')
    .filter((line) => /^ {2}\S/.test(line))
    .map((line) => line.trim().split(/\s+#\s/)[0].trim());
}

/** Every tracked file at or below the owned paths, and a path no file has yet as it is. */
function ownedFiles(paths, { cwd = process.cwd() } = {}) {
  return paths.flatMap((path) => {
    const result = spawnSync('git', ['ls-files', '--', path], { cwd, encoding: 'utf8' });
    const files = String(result.stdout).split('\n').filter(Boolean);
    return files.length ? files : [path];
  });
}

/**
 * Which model to call the implementer on (docs/engineering/agent-effort.md). Sonnet was measured on
 * small screen repairs alone, so one owned file outside screen code and its documents keeps the agent's own model.
 */
export function suggestedModel(owns, { cwd = process.cwd(), files = ownedFiles } = {}) {
  const paths = files(owns, { cwd });
  const exposed = paths.find((path) => securityRules[0].matches.some((pattern) => pattern.test(path)));
  if (exposed) return `the implementer's own model with effort: high; ${exposed} is a security surface`;
  const other = paths.find((path) => !/^(?:src|messages|app\/styles|docs)\//.test(path));
  if (other) return `the implementer's own model; ${other} is not screen code`;
  return 'model: sonnet, effort: high for a small repair whose cause and failing test the brief names; the implementer\'s own model for anything else';
}

/** Six handoff headings in order (docs/engineering/agent-team.md), the mechanical lines filled in. */
export function renderBrief({ slug, branch, worktree, shared, owns, read, budget, port, checks }) {
  const portLine = port
    ? 'Servers may run. Set no port: Playwright takes 3110/3111 (static) or 3100 (dev), or a free pair no other checkout holds when another one has them, and `pnpm ui:look` picks its own. Add `PLAYWRIGHT_STATIC=1` when proof must cover the exported build, also for `pnpm checks:changed`. Stop every server you start.'
    : 'No server may run.';
  const sharedNote = shared ? ` never the shared checkout \`${shared}\`` : ' never the shared checkout other sessions use';
  const checkLines = checks.length ? checks.map((command) => `  - \`${command}\``) : ['  - (no focused check suggested)'];
  return [
    `# Brief: ${slug}`,
    '',
    '## Intent',
    '',
    '(Lead: the purpose, the end state, the constraints, and what the receiver may decide alone.)',
    '',
    `- Worktree: \`${worktree}\`, your own;${sharedNote}. The lead creates it: \`git worktree add ${worktree} -b ${branch}\`.`,
    `- Branch: \`${branch}\`. Before every commit run \`git -C ${worktree} branch --show-current\`; if it does not print \`${branch}\`, do not commit: stop and send \`ESCALATE\` to the lead.`,
    `- Port: ${portLine}`,
    `- Owned files: ${owns.map((p) => `\`${p}\``).join(', ')}; everything else is read-only, except a call site, type or test that must follow your own change: edit it without asking and list it in the report. If the slice adds modules loaded at runtime (glob, readdir, dynamic import), it also owns \`scripts/quality/dead-code/\`.`,
    '- No `git stash`, no `git add -A`, and no worktree deletion; the lead cleans up.',
    '- Copy no worktree and no build folder (`cp -R`), not even for a trial: every file copied or deleted is a change macOS tells each program that watches files, up to a million at a time. Your worktree starts with the built libraries.',
    '- Scratch: your session scratchpad only; never ~/scratch or the repository.',
    `- Merge: commit on branch \`${branch}\` in your own worktree; do not push and open no pull request. The lead merges it into the integration branch with \`--no-ff\` as soon as it returns; never squash, rebase or cherry-pick.`,
    `- Budget: ${budget || 'none'}.`,
    '',
    '## Done',
    '',
    '- Checks that must stay green:',
    ...checkLines,
    '- While editing, run only what answers in seconds (the touched tests, `tsc` or `cargo check -p <crate>` and that crate\'s tests).',
    '- When the work is finished, run `pnpm checks:changed -- --run --slice` once. After a small fix, rerun only what failed. Once the lead has merged the slice, do not run slice checks again.',
    '- The slow steps that run leaves out (browser specs, builds and the others it names) run once, in the lead\'s `pnpm integration:pr`. You may run by name a browser spec that proves your own behaviour. Quote every command exactly as run.',
    '- Report also what was hard though it worked: a command that misled you or was slow, a rule that did not fit, context you loaded and did not need. `None` is an answer.',
    '',
    '## Facts',
    '',
    `- Primary sources: ${read.length ? read.map((p) => `\`${p}\``).join(', ') : 'the owned files'}.`,
    '(Lead: each fact the receiver needs, with its evidence path.)',
    '',
    '## Uncertainty',
    '',
    '(Lead: what is not known yet; "unknown" is a valid answer.)',
    '',
    '## If-then',
    '',
    '- If a choice changes user-visible behaviour, a public name or another slice\'s file, stop and report it as a question with the options.',
    '- If the work runs longer than an hour, send the lead three lines before the finishing checks (what now works, the choices you made that this brief did not name, what is open), then go on without waiting.',
    '',
    '## Restatement',
    '',
    '(Receiver: the task in your own words, at most two lines, before any work.)',
    '',
  ].join('\n');
}

export async function main({ argv = process.argv.slice(2), stdout = process.stdout, stderr = process.stderr, cwd = process.cwd(), checks = suggestedChecks, model = suggestedModel, shared = sharedCheckout } = {}) {
  let options;
  let worktree;
  const sharedPath = shared({ cwd });
  try {
    options = parseArgs(argv);
    worktree = writerWorktree({ ...options, shared: sharedPath });
  } catch (error) {
    stderr.write(`[brief-new] ${error.message}\n${USAGE}\n`);
    return 1;
  }
  stdout.write(renderBrief({ ...options, worktree, shared: sharedPath, checks: checks(options.owns, { cwd }) }));
  stderr.write(`[brief-new] Call it on: ${model(options.owns, { cwd })}.\n`);
  return 0;
}

if (import.meta.main) {
  process.exitCode = await main();
}
