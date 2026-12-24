#!/usr/bin/env node
/**
 * What main's own runs say about its health, the lines `pnpm pr:land` prints as warnings: a red or
 * stale whole browser run with its failing specs, a red post-merge ACP registry check, a red
 * post-merge Checks or Rust run, a red audit or website deploy, a head without its checks two hours
 * after the newest start, and a red or missing whole Rust run with what merged since the last green one. Those lines reached only a landing log, so a red whole run went unread until a release
 * needed a green one.
 *
 * `pnpm main:health` prints them. `--session-start` is the SessionStart hooks' form: the answer is
 * kept for an hour in the repository's shared Git folder, so parallel sessions ask GitHub once; all
 * `gh` calls share 15 seconds; nothing is printed when main is healthy or GitHub cannot be reached,
 * and it always exits 0, since a session must never wait on or fail over it.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { createGithub } from '../lib/landing/pr-land/github-cli.mjs';
import { mainHealthWarnings } from '../lib/landing/pr-land/main-health.mjs';

export const SESSION_CACHE_MINUTES = 60;
/** Measured 6.6 s for a red whole run (2026-11-30); a slower GitHub prints nothing and is asked again next session. */
const SESSION_BUDGET_MS = 15_000;

/** The session-start text: a heading over one line per warning, or nothing when there is none. */
export function sessionStartText(warnings) {
  if (warnings.length === 0) return '';
  return [
    "## main's health (read before starting work)",
    '',
    ...warnings.map((warning) => `- ${warning}`),
    '',
    'A red whole browser or Rust run blocks the next release; repair it before new work piles onto it.',
    '',
  ].join('\n');
}

/** The cached text when it is younger than `maxAgeMinutes`, else null. */
export function readFreshCache(path, nowMs, maxAgeMinutes = SESSION_CACHE_MINUTES) {
  try {
    if (nowMs - statSync(path).mtimeMs > maxAgeMinutes * 60_000) return null;
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

function gh(args, { allowFailure = false, timeout } = {}) {
  try {
    return execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'], timeout });
  } catch (error) {
    if (allowFailure) return { failed: true, output: `${error.stderr ?? ''}${error.stdout ?? ''}` };
    throw new Error(`gh ${args.slice(0, 3).join(' ')} failed: ${`${error.stderr ?? ''}`.trim() || error.message}`);
  }
}

/** With `budgetMs`, every `gh` call shares one deadline; past it a call fails at once. */
function readWarnings({ budgetMs } = {}) {
  const deadline = budgetMs === undefined ? Infinity : Date.now() + budgetMs;
  const run = (args, options) => {
    const left = deadline - Date.now();
    if (left <= 0) throw new Error('main health: out of time');
    return gh(args, { ...options, timeout: Number.isFinite(left) ? left : undefined });
  };
  const slug = JSON.parse(run(['repo', 'view', '--json', 'nameWithOwner'])).nameWithOwner;
  return mainHealthWarnings({ gh: createGithub(slug, run), now: () => Date.now() });
}

function sessionStart() {
  let cache = null;
  try {
    const common = execFileSync('git', ['rev-parse', '--git-common-dir'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    cache = join(resolve(common), 'atlas', 'main-health.md');
  } catch {
    return;
  }
  const cached = readFreshCache(cache, Date.now());
  if (cached !== null) {
    process.stdout.write(cached);
    return;
  }
  let text;
  try {
    text = sessionStartText(readWarnings({ budgetMs: SESSION_BUDGET_MS }));
  } catch {
    return;
  }
  try {
    mkdirSync(dirname(cache), { recursive: true });
    writeFileSync(cache, text);
  } catch {
    /* a read-only Git folder only costs the next session another look */
  }
  process.stdout.write(text);
}

if (import.meta.main) {
  if (process.argv.includes('--session-start')) {
    sessionStart();
  } else {
    const warnings = readWarnings();
    console.log(warnings.length === 0 ? "main's whole browser run, whole Rust run and post-merge runs are green and current." : warnings.map((warning) => `- ${warning}`).join('\n'));
    process.exitCode = warnings.length === 0 ? 0 : 1;
  }
}
