#!/usr/bin/env node
// Prints the `environment` map an experiment post carries (`docs/experiments/README.md`), read from
// this machine and repository, as YAML ready to paste into the post's frontmatter. With
// `--sample <seconds> -- <command>` it runs the command, reads the 1-minute load average every
// <seconds> seconds while it runs, and fills `load_avg_1m_start` and `load_avg_1m_max` from that;
// the command's output, wall seconds and exit code go to stderr, and the script exits with the
// command's code. Notes on what to edit by hand (`models`) also go to stderr, so stdout stays YAML.
//
//   pnpm experiments:env
//   pnpm experiments:env --sample 2 -- pnpm test:records
//
// `concurrent_agent_sessions` counts the person's running `claude` and `codex` programs, the
// executable names the app's work-status view credits as agents; subagents run inside their
// session's process and are not counted, and the session running this command is.

import { execFileSync, spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { parseFrontmatter } from '../lib/frontmatter-codec.mjs';
import { ENVIRONMENT_NUMBERS, ENVIRONMENT_STRINGS } from '../lib/records/experiment-posts.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const USAGE = 'usage: pnpm experiments:env [--sample <seconds> -- <command...>]';

/** A command's trimmed stdout, or null when it is missing or fails. */
function read(command, args, cwd = ROOT) {
  try {
    return execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
  } catch {
    return null;
  }
}

const sysctl = (name) => (process.platform === 'darwin' ? read('sysctl', ['-n', name]) : null);
const asNumber = (text) => (text !== null && Number.isFinite(Number(text)) ? Number(text) : null);

/** The 1-minute load average, or null where the OS has none (Windows reports zeros). */
export const loadNow = () => (process.platform === 'win32' ? null : Math.round(os.loadavg()[0] * 100) / 100);

/** Running `claude` and `codex` programs of this user, matched by executable name as work status does. */
function agentSessions() {
  const listing = read('ps', ['-x', '-o', 'comm=', '-U', String(process.getuid?.() ?? '')]);
  if (listing === null) return null;
  return listing.split('\n').filter((line) => {
    const file = line.trim();
    return /(?:^|\/)(?:claude|codex)$/.test(file) || /\/claude\/versions\/[^/]+$/.test(file);
  }).length;
}

/** Every configured agent role's model and effort, from `.claude/agents/`; the author keeps the roles that ran. */
function configuredModels(root) {
  let names;
  try {
    names = readdirSync(path.join(root, '.claude/agents')).filter((name) => name.endsWith('.md')).sort();
  } catch {
    return null;
  }
  const pairs = names.flatMap((name) => {
    const { frontmatter } = parseFrontmatter(readFileSync(path.join(root, '.claude/agents', name), 'utf8'));
    return frontmatter.model && frontmatter.effort ? [`${name.slice(0, -3)}: ${frontmatter.model} ${frontmatter.effort}`] : [];
  });
  return pairs.length > 0 ? pairs.join('; ') : null;
}

function operatingSystem() {
  if (process.platform === 'darwin') {
    const version = read('sw_vers', ['-productVersion']);
    const build = read('sw_vers', ['-buildVersion']);
    if (version) return `macOS ${version}${build ? ` (${build})` : ''}`;
  }
  return `${os.type()} ${os.release()}`;
}

function pnpmVersion() {
  const agent = /\bpnpm\/(\S+)/.exec(process.env.npm_config_user_agent ?? '');
  return agent?.[1] ?? read('pnpm', ['--version']);
}

function ciRunner() {
  if (process.env.GITHUB_ACTIONS !== 'true') return null;
  return ['github', process.env.ImageOS ?? process.env.RUNNER_OS, process.env.RUNNER_ARCH].filter(Boolean).join(' ');
}

/** The environment map, `none` wherever this machine cannot answer. `load` overrides the load keys. */
export function readEnvironment(root = ROOT, load = { start: loadNow(), max: null }) {
  const memory = asNumber(sysctl('hw.memsize')) ?? os.totalmem();
  const worktrees = read('git', ['worktree', 'list', '--porcelain'], root);
  const values = {
    cpu_cores: asNumber(sysctl('hw.ncpu')) ?? os.cpus().length,
    performance_cores: asNumber(sysctl('hw.perflevel0.physicalcpu')),
    memory_gb: Math.round(memory / 2 ** 30),
    load_avg_1m_start: load.start,
    load_avg_1m_max: load.max,
    concurrent_agent_sessions: agentSessions(),
    worktrees: worktrees === null ? null : worktrees.split('\n').filter((line) => line.startsWith('worktree ')).length,
    chip: sysctl('machdep.cpu.brand_string') ?? os.cpus()[0]?.model?.trim() ?? null,
    os: operatingSystem(),
    node: process.version,
    pnpm: pnpmVersion(),
    rustc: read('rustc', ['--version'])?.replace(/^rustc /, '') ?? null,
    models: configuredModels(root),
    ci_runner: ciRunner(),
    base_commit: read('git', ['rev-parse', 'HEAD'], root),
  };
  return Object.fromEntries([...ENVIRONMENT_NUMBERS, ...ENVIRONMENT_STRINGS].map((key) => [key, values[key] ?? 'none']));
}

/** The map as frontmatter YAML: numbers bare, every string quoted so a version never reads as a number. */
export function environmentYaml(environment) {
  const lines = Object.entries(environment).map(([key, value]) =>
    `  ${key}: ${typeof value === 'number' || value === 'none' ? value : JSON.stringify(value)}`);
  return `environment:\n${lines.join('\n')}\n`;
}

/** `{ interval, command }` from the arguments after the script name, or `{ error }`. */
export function parseArguments(argv) {
  const args = argv[0] === '--' ? argv.slice(1) : argv;
  if (args.length === 0) return { interval: null, command: [] };
  if (args[0] !== '--sample') return { error: `unknown argument: ${args[0]}` };
  const interval = Number(args[1]);
  if (!Number.isFinite(interval) || interval <= 0) return { error: `--sample needs a positive number of seconds, not ${args[1] ?? 'nothing'}` };
  if (args[2] !== '--' || args.length < 4) return { error: '--sample needs `-- <command>` to run' };
  return { interval, command: args.slice(3) };
}

/** Runs `command`, reading the load every `interval` seconds; resolves its load, wall seconds and exit code. */
function sampleRun(command, interval) {
  const started = performance.now();
  const start = loadNow();
  let max = start;
  const sample = () => {
    const now = loadNow();
    if (now !== null) max = Math.max(max ?? now, now);
  };
  const timer = setInterval(sample, interval * 1000);
  return new Promise((resolve) => {
    const child = spawn(command[0], command.slice(1), { stdio: ['inherit', 2, 2] });
    const finish = (code) => {
      clearInterval(timer);
      sample();
      resolve({ load: { start, max }, wallSeconds: Math.round((performance.now() - started) / 100) / 10, exitCode: code });
    };
    child.on('error', (error) => {
      console.error(`[experiments:env] could not run ${command[0]}: ${error.message}`);
      finish(127);
    });
    child.on('exit', (code, signal) => finish(code ?? (signal ? 128 + (os.constants.signals[signal] ?? 0) : 1)));
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const parsed = parseArguments(process.argv.slice(2));
  if (parsed.error) {
    console.error(`[experiments:env] ${parsed.error} (${USAGE})`);
    process.exit(1);
  }
  let exitCode = 0;
  let load;
  if (parsed.command.length > 0) {
    const run = await sampleRun(parsed.command, parsed.interval);
    load = run.load;
    exitCode = run.exitCode;
    console.error(`[experiments:env] ${parsed.command.join(' ')}: wall_seconds ${run.wallSeconds}, exit_code ${run.exitCode}, `
      + `load_avg_1m start ${run.load.start ?? 'none'} max ${run.load.max ?? 'none'} (read every ${parsed.interval} s)`);
  } else {
    console.error('[experiments:env] no run sampled, so load_avg_1m_max is none; use --sample <seconds> -- <command> to measure it');
  }
  console.error('[experiments:env] models lists every configured agent role; keep the roles that ran and add the lead\'s model and effort');
  process.stdout.write(environmentYaml(readEnvironment(ROOT, load)));
  process.exit(exitCode);
}
