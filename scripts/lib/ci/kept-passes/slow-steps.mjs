/**
 * Runs a Playwright or Rust step so that only the spec files or crates without a kept pass start,
 * and keeps each pass it can tell apart (`browser-passes.mjs`, `rust-passes.mjs` own the keys).
 *
 * A pass is kept when the run's own report names it, it needed no second try, and its key is the
 * same before and after the run. Everything else runs again next time.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { stepTier } from '../check-steps.mjs';
import { browserContext, parseBrowserStep, playwrightOutcomes, specKey, specRefusal } from './browser-passes.mjs';
import { crateKey, junitConfig, nextestOutcomes, parseRustStep, rustContext } from './rust-passes.mjs';
import { repositorySnapshot } from './snapshot.mjs';

/** A part of a chain that only builds what the next part runs: when it fails, nothing after it can pass. */
const BUILD_PART = /^(?:pnpm (?:build(?::[a-z-]+)?|mcp:build-binary|mcp:differential:build)|cargo build\b.*)$/;
/** A script body's part the runner can start itself; a bare `vitest` needs the script's own path. */
const STARTS_ALONE = /^(?:pnpm|node|cargo) /;
const ENDS_THE_RUN = /^pnpm (?:-s )?typecheck(?:\s|$)/;

const parseSlow = (command) => parseBrowserStep(command) ?? parseRustStep(command);

/** Whether a failure of `command` makes every later check fail for the same reason. */
export function endsTheRun(command) {
  return BUILD_PART.test(command) || ENDS_THE_RUN.test(command);
}

function chainOf(command, scripts) {
  const name = /^pnpm ([a-z][a-z0-9:-]*)$/.exec(command)?.[1];
  const body = name && !scripts[`pre${name}`] && !scripts[`post${name}`] ? scripts[name] : undefined;
  const splits = typeof body === 'string' && body.includes('scripts/ci/rust-test.mjs')
    && body.split(' && ').every((part) => STARTS_ALONE.test(part.trim()));
  return splits ? body : command;
}

/**
 * A chain as the rows the runner can time, skip and fail one by one: each build goes to the
 * `prepare` of the part after it, and each Playwright or Rust part becomes a row of its own with its
 * parsed `slow` step. A chain with neither stays one row. `tier` keeps the chain's place in the order.
 */
export function splitSlowSteps(rows, scripts = {}) {
  return rows.flatMap((row) => {
    const chain = chainOf(row.command, scripts);
    const parts = chain.split(' && ').map((part) => part.trim());
    const tier = stepTier(row.command);
    if (/[;|`$<>]/.test(chain)) return [row];
    const prepare = [];
    while (parts.length > 1 && BUILD_PART.test(parts[0])) prepare.push(parts.shift());
    if (!parts.some((part) => parseSlow(part))) {
      return prepare.length === 0 ? [row] : [{ ...row, command: parts.join(' && '), prepare, tier }];
    }
    const out = [];
    for (const part of parts) {
      if (BUILD_PART.test(part)) {
        prepare.push(part);
        continue;
      }
      const slow = parseSlow(part);
      const own = prepare.splice(0);
      out.push({ ...row, command: part, ...(slow || own.length > 0 ? { prepare: own, tier, ...(slow ? { slow } : {}) } : {}) });
    }
    return prepare.length === 0 ? out : [...out, { ...row, command: prepare.join(' && '), tier }];
  });
}

const ADAPTERS = {
  browser: { read: browserContext, key: specKey, refusal: specRefusal, noun: 'spec files', outcomes: playwrightOutcomes },
  rust: {
    read: rustContext, key: crateKey, noun: 'crates',
    outcomes: (text, { code, units, step }) => {
      if (step.kind === 'rust-test') return nextestOutcomes(text, { code, units });
      // Clippy and `cargo test` name no crate on failure, so a failed run tells nothing apart.
      return new Map(code === 0 ? units.map((unit) => [unit, { passed: true, steady: true, seconds: 0 }]) : []);
    },
  },
};

/** Why units have no key, the most common reason first, so one helper that takes many keys shows. */
function refusalsOf(units, { refusal }, context) {
  if (!refusal) return 'they read what no key can hold';
  const counts = new Map();
  for (const unit of units) {
    const reason = refusal(unit, context) ?? 'its key could not be made';
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).map(([reason, count]) => `${count} ${reason}`).join('; ');
}

/**
 * Runs one split row. `run(command)` starts a command and resolves its exit code. Returns the code, the
 * command that reruns what failed, `build` when a build before it failed, how many units ran, and
 * the seconds the skipped ones took when they passed.
 */
export async function runSlowStep(row, {
  root, env = process.env, store, fresh = false, run, say, clock = Date.now,
  snapshotOf = repositorySnapshot, options = {},
}) {
  const { slow: step, prepare = [] } = row;
  const adapter = step.kind === 'browser' ? ADAPTERS.browser : ADAPTERS.rust;
  const nothing = { ran: 0, skipped: 0, saved: 0 };
  const build = async () => {
    for (const command of prepare) {
      const code = await run(command);
      if (code !== 0) return { ...nothing, code, build: true, rerun: command };
    }
    return null;
  };
  // The built folders are a spec's input, so they are built before anything is looked up.
  const failedFirst = step.kind === 'browser' ? await build() : null;
  if (failedFirst) return failedFirst;
  const read = () => (store ? adapter.read(step, { root, env, prepare, snapshot: snapshotOf({ root }), ...options }) : null);
  const before = read();
  const units = before?.units ?? [];
  const keys = new Map(units.map((unit) => [unit, adapter.key(unit, before)]));
  const found = new Map(units.flatMap((unit) => {
    const record = keys.get(unit) && !fresh ? store.find(keys.get(unit)) : null;
    return record ? [[unit, record]] : [];
  }));
  const left = units.filter((unit) => !found.has(unit));
  const saved = [...found.values()].reduce((sum, record) => sum + (record.seconds ?? 0), 0);
  if (store && !before) say(`no pass is read or kept for this step: something its verdict depends on cannot be told`);
  if (found.size > 0) say(`skip ${found.size} of ${units.length} ${adapter.noun}: passed on the same inputs; ${left.length} to run`);
  const unkeyed = left.filter((unit) => !keys.get(unit));
  if (unkeyed.length > 0) say(`${unkeyed.length} of them always run: ${refusalsOf(unkeyed, adapter, before)}`);
  for (const [unit, climbs] of before?.wide ?? []) {
    if (left.includes(unit)) say(`${unit} counts every file as its input until declared-climbs.mjs says what this reads: ${climbs.join('; ')}`);
  }
  if (before && left.length === 0) return { ...nothing, code: 0, skipped: found.size, saved };
  const failedLater = step.kind === 'browser' ? null : await build();
  if (failedLater) return failedLater;

  const started = clock();
  if (!before) {
    const code = await run(row.command);
    return { ...nothing, code, ran: 1, rerun: [...prepare, row.command].join(' && ') };
  }
  const directory = mkdtempSync(join(tmpdir(), 'atlas-kept-'));
  let code;
  let text = null;
  try {
    const report = join(directory, step.kind === 'browser' ? 'report.json' : 'report.xml');
    const config = join(directory, 'nextest.toml');
    if (step.kind === 'rust-test') writeFileSync(config, junitConfig(report));
    const command = step.runCommand(left, step.kind === 'rust-test' ? config : report);
    say(`running ${step.partCommand(left)}`);
    code = await run(command);
    try { text = readFileSync(report, 'utf8'); } catch { text = null; }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  const wall = (clock() - started) / 1000;
  const outcomes = adapter.outcomes(text, { code, units: left, root, step });
  const good = left.filter((unit) => keys.get(unit) && outcomes.get(unit)?.passed && outcomes.get(unit).steady);
  const after = good.length > 0 ? read() : null;
  const total = [...outcomes.values()].reduce((sum, outcome) => sum + outcome.seconds, 0);
  let kept = 0;
  for (const unit of good) {
    if (!after || adapter.key(unit, after) !== keys.get(unit)) continue;
    const share = total > 0 ? outcomes.get(unit).seconds / total : 1 / left.length;
    try {
      store.record(keys.get(unit), [...prepare, step.partCommand([unit])].join(' && '), Math.round(wall * share * 10) / 10);
      kept += 1;
    } catch { /* an unwritable store only costs a rerun */ }
  }
  say(`kept ${kept} of ${left.length} ${adapter.noun} that ran`);
  const told = left.filter((unit) => outcomes.get(unit)?.passed === false);
  const failed = told.length > 0 ? told : left;
  if (code === 0 && told.length > 0) say(`no test ran or ended in ${told.join(' ')}`);
  return {
    code: code === 0 && told.length > 0 ? 1 : code,
    ran: left.length, skipped: found.size, saved,
    rerun: [...prepare, step.partCommand(failed)].join(' && '),
  };
}
