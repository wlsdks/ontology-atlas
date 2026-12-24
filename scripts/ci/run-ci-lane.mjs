#!/usr/bin/env node
import { appendFileSync, closeSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { spawn as spawnAsync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { commandLoads, decodePlan, FULL_LANE_COMMANDS, isRelatedSweep, lanesOn } from './classify-change.mjs';
import { collapseCoveredNodeTests } from './suggest-focused-checks.mjs';
import { MERGE_SMOKE_SPECS } from './merge-smoke-specs.mjs';
import { MAIN_EVENT } from './plan-base.mjs';
import { quarantinedVitestFiles, readQuarantine, vitestExcludeGlob } from '../lib/ci/quarantine.mjs';
import { handedCommand } from '../lib/ci/source-rules-command.mjs';

/*
 * Measurement files never ride a shard: a ratio's result depends on which files land beside it.
 * The sweeps name every other Vitest project here and the `perf` lane runs that one alone, after
 * the machine's other lanes. A project left out of this list runs in no sweep at all, so
 * `vitest-shared-context.contract.test.ts` holds it to `vitest.config.ts`.
 */
export const SWEPT_VITEST_PROJECTS = Object.freeze(['contract-node', 'contract-node-isolated', 'unit-node', 'unit-node-isolated', 'jsdom', 'jsdom-forks']);
const MEASURED_LANES_EXCLUDED = SWEPT_VITEST_PROJECTS.map((name) => `--project=${name}`).join(' ');

function unique(values) {
  return [...new Set(values)];
}

function shellArgument(value) {
  if (value.includes('\0')) throw new Error('CI comparison contains a NUL byte');
  return `'${value.replaceAll("'", `'"'"'`)}'`;
}

function planFromEnvironment(env = process.env) {
  return decodePlan(env.CI_IMPACT_PLAN);
}

/**
 * Gate commands that compile the Tauri crate, which the Linux gates runner cannot (no
 * GTK/WebKitGTK headers, so `glib-sys` fails). The bridge contract still runs on the Windows beta
 * job and the macOS release rehearsal, so dropping it here is routing, not a skipped gate.
 */
export const MACOS_ONLY_GATE_COMMANDS = Object.freeze(['pnpm test:desktop:bridge']);

/** The lanes whose Vitest sweeps leave the quarantined files out. */
const QUARANTINE_LANES = Object.freeze(['unit', 'perf']);

/**
 * A Vitest sweep with every quarantined file excluded, so none of them blocks a merge; main's
 * hourly run runs them through `node scripts/ci/quarantine.mjs run-unit`. Package scripts that
 * name their own files are left as written.
 */
function withoutQuarantined(command, quarantinedVitest) {
  if (quarantinedVitest.length === 0 || !/^(?:node scripts\/ci\/failed-once\.mjs )?(?:pnpm (?:exec vitest (?:run|related)|test:perf)|node scripts\/ci\/vitest-related-changed\.mjs)\b/.test(command)) return command;
  return `${command}${quarantinedVitest.map((file) => ` --exclude=${shellArgument(vitestExcludeGlob(file))}`).join('')}`;
}

const RELATED_SWEEP_WITH_AFFECTED_OPTIONS = "pnpm exec vitest related --run --passWithNoTests --exclude='tests/contract/**' ";
const SWEPT_SOURCE = /^(?:[\w./-]+|'[^' ]+')$/;

/**
 * The sources of a `vitest related` sweep whose options are the affected run's, else none. A
 * quoted source (`'src/app/routes/$locale/...'`) joins with its quotes on. Each source is tested
 * alone: one pattern over the whole list (`((?:[\w./-]+ ?)+)$`) backtracked exponentially when
 * plain sources preceded a quoted one, and the lane hung before it printed a line.
 */
function relatedSources(command) {
  if (!command.startsWith(RELATED_SWEEP_WITH_AFFECTED_OPTIONS)) return [];
  const sources = command.slice(RELATED_SWEEP_WITH_AFFECTED_OPTIONS.length).split(' ');
  return sources.every((source) => SWEPT_SOURCE.test(source)) ? sources : [];
}

/**
 * The test files the change adds or edits, three times at once with no retry, so an unsteady test is
 * red on the change that brings it. Main's own run and a full run have no such change to judge.
 */
function repeatOfChangedTests({ base, shard, eventName }) {
  // A full run has no branch to compare with, and `checks.yml` then passes a bare `origin/`.
  if (!base || base.endsWith('/') || !['pull_request', 'merge_group', 'workflow_dispatch'].includes(eventName)) return [];
  return [`pnpm tests:repeat-changed --base=${shellArgument(base)} --shard=${shard}`];
}

const NODE_TEST_FILES = /^(?:pnpm exec )?node --test ((?:[\w./-]+\.test\.mjs ?)+)$/;

/** The plain `node --test` commands as one, at the place of the first: Node runs their files beside each other. */
function inOneNodeTestRun(commands) {
  const files = unique(commands.flatMap((command) => NODE_TEST_FILES.exec(command)?.[1].trim().split(' ') ?? []));
  const at = commands.findIndex((command) => NODE_TEST_FILES.test(command));
  return commands.flatMap((command, index) => (index === at ? [`pnpm exec node --test ${files.join(' ')}`] : NODE_TEST_FILES.test(command) ? [] : [command]));
}

/** `"2/3"` -> `[2, 3]`, refusing anything that is not a shard. */
export function shardParts(shard) {
  if (!/^[1-9]\d*\/[1-9]\d*$/.test(String(shard))) {
    throw new Error(`invalid shard: ${shard}`);
  }
  const [index, total] = String(shard).split('/').map(Number);
  if (index > total) throw new Error(`shard ${shard} is out of range`);
  return [index, total];
}

export function commandsForLane({
  lane,
  plan,
  base,
  shard = '1/1',
  eventName = 'pull_request',
  platform = process.platform,
  prebuilt = false,
  quarantinedVitest = [],
}) {
  // Every lane of one machine (`lanesOn`), which `runCiLane` runs side by side.
  if (lane === 'change') {
    return lanesOn(...shardParts(shard)).flatMap((each) =>
      commandsForLane({ lane: each, plan, base, shard, eventName, platform, quarantinedVitest: QUARANTINE_LANES.includes(each) ? quarantinedVitest : [] }));
  }
  if (!plan?.lanes?.[lane] && !['static', 'web', 'e2e'].includes(lane)) {
    throw new Error(`unknown CI lane: ${lane}`);
  }
  // A push that reuses its tree's passing run verifies nothing again.
  if (plan.reusedFrom) return [];

  if (lane === 'gates') {
    const commands = [...plan.lanes.gates.commands];
    if (eventName === 'pull_request' && base) {
      commands.unshift(`pnpm decisions:check -- --base=${shellArgument(base)}`);
      // Names the vault nodes whose source this change edits, as a notice on the run. It never fails the lane.
      commands.push(`pnpm vault:freshness -- --base=${shellArgument(base)}`);
    }
    return inOneNodeTestRun(collapseCoveredNodeTests(unique(
      platform === 'darwin'
        ? commands
        : commands.filter((command) => !MACOS_ONLY_GATE_COMMANDS.includes(command)),
    ).map((command) => ({ command }))).commands.map((row) => row.command));
  }

  /**
   * Both Vitest invocations take `--shard`, so runners split the files. Do not shard what is not a
   * file sweep: `pnpm knip` walks the whole dependency graph. Those commands run on shard 1 and the
   * other shards say so in their log.
   */
  if (lane === 'unit') {
    const unit = plan.lanes.unit;
    const [index, total] = shardParts(shard);
    // A red main holds every merge, so there a failed test counts once it failed in two processes.
    const twice = eventName === MAIN_EVENT ? 'node scripts/ci/failed-once.mjs ' : '';
    const sharded = (command) => `${twice}${command}${total > 1 ? ` --shard=${index}/${total}` : ''}`;
    const wholeGraphOnly = index === 1;
    if (unit.mode === 'full') {
      return [...FULL_LANE_COMMANDS.unit.flatMap((command) => {
        if (command === 'pnpm test:run') {
          return [withoutQuarantined(sharded(`pnpm exec vitest run ${MEASURED_LANES_EXCLUDED}`), quarantinedVitest)];
        }
        return wholeGraphOnly ? [command] : [];
      }), ...repeatOfChangedTests({ base, shard, eventName })];
    }
    const commands = [];
    if (unit.knip && wholeGraphOnly) commands.push('pnpm knip');
    // A related sweep with the affected run's own options joins it: two sweeps ran every test
    // importing both a changed file and a named source twice.
    const joined = unit.affected ? unit.extraCommands.filter((command) => relatedSources(command).length > 0) : [];
    if (unit.affected) {
      if (!base) throw new Error('affected Vitest lane requires a comparison base');
      const sources = unique(joined.flatMap(relatedSources));
      commands.push(sharded(
        `node scripts/ci/vitest-related-changed.mjs --changed=${shellArgument(base)}${plan.near ? ' --near' : ''} -- --passWithNoTests --exclude='tests/contract/**' ${[...sources, MEASURED_LANES_EXCLUDED].join(' ')}`,
      ));
    }
    if (unit.mode !== 'skip') commands.push(sharded(`pnpm exec vitest run tests/contract ${MEASURED_LANES_EXCLUDED}`));
    for (const command of unit.extraCommands.filter((entry) => !joined.includes(entry))) {
      if (isRelatedSweep(command)) commands.push(sharded(`${command} ${MEASURED_LANES_EXCLUDED}`));
      else if (wholeGraphOnly) commands.push(command);
    }
    if (unit.mode !== 'skip') commands.push(...repeatOfChangedTests({ base, shard, eventName }));
    return unique(commands).map((command) => withoutQuarantined(command, quarantinedVitest));
  }

  /*
   * The measurement files the unit sweeps skip. `affected` lets
   * Vitest's import graph choose which of them reach the change; `full` runs them all.
   */
  if (lane === 'perf') {
    const { mode } = plan.lanes.perf;
    if (mode === 'full') return [withoutQuarantined('pnpm test:perf', quarantinedVitest)];
    if (mode === 'affected') {
      if (!base) throw new Error('affected perf lane requires a comparison base');
      return [withoutQuarantined(`pnpm test:perf --changed=${shellArgument(base)} --passWithNoTests`, quarantinedVitest)];
    }
    return [];
  }

  if (lane === 'mcp') return [...plan.lanes.mcp.commands];

  const build = prebuilt ? '' : 'pnpm build && ';
  if (lane === 'static') return [prebuilt
    ? 'PLAYWRIGHT_STATIC=1 pnpm exec playwright test tests/e2e/contextual-meaning-editor.spec.ts'
    : 'pnpm test:e2e:meaning-editor-built'];
  if (lane === 'web') return [
    `${build}PLAYWRIGHT_STATIC=1 pnpm exec playwright test tests/e2e/web-surface-smoke.spec.ts`,
  ];
  if (lane === 'e2e') {
    const e2e = plan.lanes.e2e;
    const dedicated = [
      ...(e2e.staticExport ? ['contextual-meaning-editor.spec.ts'] : []),
      ...(e2e.webSurface ? ['web-surface-smoke.spec.ts'] : []),
    ];
    shardParts(shard);
    if (e2e.mode === 'full') {
      const exclusions = dedicated.map((file) => ` --exclude=${file}`).join('');
      return [`${build}PLAYWRIGHT_STATIC=1 node scripts/ci/run-playwright-ci.mjs --shard=${shard}${exclusions}`];
    }
    if (e2e.mode === 'targeted' || e2e.mode === 'smoke') {
      if (e2e.mode === 'targeted' && e2e.specs.length === 0) throw new Error('targeted Playwright plan has no specs');
      // Before merge: the specs the change reaches plus the merge smoke set, balanced over every
      // shard. Both Playwright projects are named, so a mapped post-merge spec runs too.
      const files = [...new Set([
        ...e2e.specs.map((file) => file.replace(/^tests\/e2e\//, '')),
        ...MERGE_SMOKE_SPECS,
      ])].filter((file) => !dedicated.includes(file)).sort();
      const only = files.map((file) => ` --only=${file}`).join('');
      return [`${build}PLAYWRIGHT_STATIC=1 node scripts/ci/run-playwright-ci.mjs --shard=${shard}${only}`];
    }
    return [];
  }

  throw new Error(`unknown CI lane: ${lane}`);
}

/**
 * Commands that read the tree and write nothing, long enough to run beside the rest of their lane
 * (`pnpm lint` alone is over half the gates lane's serial time).
 */
export const CONCURRENT_COMMANDS = Object.freeze(['pnpm lint', 'pnpm licenses:check', 'pnpm notice:check']);

/** Start a command beside the serial ones, its output held in a file until it is reported. */
function startConcurrent(command, { cwd, env }) {
  const directory = mkdtempSync(join(tmpdir(), 'atlas-ci-lane-'));
  const file = join(directory, 'output.log');
  const fd = openSync(file, 'w');
  const started = Date.now();
  const child = spawnAsync(command, { cwd, env, shell: true, stdio: ['ignore', fd, fd] });
  closeSync(fd);
  const done = new Promise((resolve) => {
    child.once('error', () => resolve({ status: 1, finished: Date.now() }));
    child.once('close', (code) => resolve({ status: code ?? 1, finished: Date.now() }));
  });
  return done.then(({ status, finished }) => {
    const output = readFileSync(file, 'utf8');
    rmSync(directory, { recursive: true, force: true });
    return { status, output, started, finished };
  });
}

/**
 * One JSON line per command into `CI_LANE_REPORT`, for `pnpm gates:yield`. A report is evidence,
 * never the gate: a failed write says so on stderr and the lane result stays what the commands
 * made it.
 */
export function appendLaneReport({ env = process.env, record, appendFile = appendFileSync, stderr = process.stderr }) {
  if (!env.CI_LANE_REPORT) return;
  const line = {
    lane: record.lane ?? '',
    shard: record.shard ?? '',
    command: record.command,
    status: record.status,
    ms: record.ms ?? 0,
    sha: env.GITHUB_SHA || '',
    runId: env.GITHUB_RUN_ID || '',
  };
  try {
    appendFile(env.CI_LANE_REPORT, `${JSON.stringify(line)}\n`);
  } catch (error) {
    stderr.write(`[ci-lane] could not write lane report ${env.CI_LANE_REPORT}: ${error instanceof Error ? error.message : String(error)}\n`);
  }
}

/**
 * What every machine has to do besides its tests, for the split of the tests (`DurationShardSequencer`).
 * It reads the plan alone, which every machine is handed, so all of them give the same answer.
 */
export function shardLoads(plan, shard) {
  return JSON.stringify({ tests: plan.testWeight ?? 0, loads: commandLoads(plan, shardParts(shard)[1]) });
}

/**
 * Commands that rewrite files other checks read (the bundled vault, the built folders). They run
 * before anything else of their machine starts.
 */
const WRITES_TREE = /^pnpm (?:docs-vault:build|build:unless-built)$/;

/**
 * One machine's lanes. What rewrites the tree goes first and alone; then the gates and the MCP checks
 * run beside the tests, each lane in its own order; the measurements go last and alone, because a
 * ratio measured beside other work pays unevenly. The tests print as they run and the others when a
 * command ends, so two never share a line. A red lane stops no other.
 */
export async function runMachine({ lanes, env = process.env, shard = '', stdout = process.stdout, stderr = process.stderr, run = runCommands, startBeside = startConcurrent }) {
  const held = async (command, options) => {
    const { status, output } = await startBeside(command, options);
    stdout.write(output);
    return { status };
  };
  const { gates = [], mcp = [], unit = [], perf = [] } = lanes;
  const written = gates.filter((command) => WRITES_TREE.test(command));
  const checked = gates.filter((command) => !WRITES_TREE.test(command));
  // Lanes beside each other share the cores, and a test's hang limit (`vitest.config.ts`) has to know it.
  const atOnce = [checked, mcp, unit].filter((commands) => commands.length > 0).length;
  const start = (lane, commands, { spawn, runs = 1 } = {}) => (commands.length === 0 ? 0 : run({
    commands, env: { ...env, ATLAS_RUNS_AT_ONCE: String(runs) }, lane, shard, stdout, stderr, ...(spawn ? { spawn } : {}),
  }));
  const codes = [await start('gates', written)];
  codes.push(...await Promise.all([
    start('gates', checked, { spawn: held, runs: atOnce }),
    start('mcp', mcp, { spawn: held, runs: atOnce }),
    start('unit', unit, { runs: atOnce }),
  ]));
  codes.push(await start('perf', perf));
  return codes.some((code) => code !== 0) ? 1 : 0;
}

function runForeground(command, options) {
  return new Promise((resolve) => {
    const child = spawnAsync(command, options);
    child.once('error', () => resolve({ status: 1 }));
    child.once('close', (status) => resolve({ status }));
  });
}

export async function runCommands({
  commands,
  cwd = process.cwd(),
  env = process.env,
  spawn = runForeground,
  startBeside = startConcurrent,
  stdout = process.stdout,
  stderr = process.stderr,
  lane = '',
  shard = '',
  appendFile = appendFileSync,
}) {
  const failures = [];
  // The report belongs to this runner: a nested runner or a test that runs `runCommands`
  // must never append its own lines to the real CI report.
  const { CI_LANE_REPORT: _report, ...childEnv } = env;
  const report = (command, status, started, finished = Date.now()) => {
    appendLaneReport({
      env, appendFile, stderr,
      record: { lane, shard, command, status: status === 0 ? 'pass' : 'fail', ms: Math.round(finished - started) },
    });
    const seconds = ((finished - started) / 1000).toFixed(1);
    stdout.write(`[ci-lane] ${status === 0 ? 'PASS' : 'FAIL'} ${seconds}s: ${command}\n`);
    if (env.GITHUB_STEP_SUMMARY) {
      const safe = command.replace(/[|`\r\n]/g, ' ');
      try { appendFileSync(env.GITHUB_STEP_SUMMARY, `- ${status === 0 ? 'PASS' : 'FAIL'} **${seconds}s**: ${safe}\n`); } catch { /* Reporting cannot change the gate result. */ }
    }
    if (status !== 0) failures.push({ command, status });
  };
  const beside = commands.length > 1 ? commands.filter((command) => CONCURRENT_COMMANDS.includes(command)) : [];
  const running = beside.map((command) => {
    stdout.write(`\n[ci-lane] started beside the lane: ${command}\n`);
    return { command, result: startBeside(command, { cwd, env: childEnv }) };
  });
  const serial = commands.filter((command) => !beside.includes(command));
  for (const [index, command] of serial.entries()) {
    stdout.write(`\n[ci-lane] (${index + 1}/${serial.length}) ${command}\n`);
    const started = Date.now();
    const result = await spawn(handedCommand(command, env), { cwd, env: childEnv, shell: true, stdio: 'inherit' });
    report(command, result.status ?? 1, started);
  }
  for (const { command, result } of running) {
    const { status, output, started, finished } = await result;
    stdout.write(`\n[ci-lane] beside the lane: ${command}\n${output}`);
    report(command, status, started, finished);
  }
  if (failures.length > 0) {
    stderr.write(
      `\n[ci-lane] ${failures.length} command(s) failed:\n` +
        failures.map(({ command, status }) => `  ${status}: ${command}`).join('\n') +
        '\n',
    );
    return 1;
  }
  stdout.write(`\n[ci-lane] ${commands.length} command(s) passed\n`);
  return 0;
}

export async function runCiLane({ argv = process.argv.slice(2), env = process.env, machine = runMachine } = {}) {
  const lane = argv.find((arg) => arg.startsWith('--lane='))?.slice('--lane='.length);
  const base = argv.find((arg) => arg.startsWith('--base='))?.slice('--base='.length) || '';
  const shard = argv.find((arg) => arg.startsWith('--shard='))?.slice('--shard='.length) || '1/1';
  if (!lane) {
    process.stderr.write('[ci-lane] --lane is required\n');
    return 2;
  }
  try {
    const plan = planFromEnvironment(env);
    const planned = (each, platform = process.platform) => commandsForLane({
      lane: each,
      plan,
      base,
      shard,
      eventName: env.GITHUB_EVENT_NAME || 'pull_request',
      platform,
      prebuilt: env.PLAYWRIGHT_PREBUILT === '1',
      quarantinedVitest: QUARANTINE_LANES.includes(each) ? quarantinedVitestFiles(readQuarantine()) : [],
    });
    const each = lane === 'change' ? lanesOn(...shardParts(shard)) : [lane];
    const lanes = Object.fromEntries(each.map((name) => [name, planned(name)]));
    for (const command of lanes.gates ? planned('gates', 'darwin').filter((entry) => !lanes.gates.includes(entry)) : []) {
      appendLaneReport({ env, record: { lane: 'gates', shard, command, status: 'skip', ms: 0 } });
      process.stdout.write(
        `[ci-lane] gates: ${command} needs a Tauri toolchain and runs on the Windows beta job and the macOS release rehearsal instead of this ${process.platform} runner\n`,
      );
    }
    if (Object.values(lanes).every((commands) => commands.length === 0)) {
      process.stdout.write(`[ci-lane] ${lane}: no affected command\n`);
      return 0;
    }
    if (lane === 'change') return await machine({ lanes, env: { ...env, ATLAS_SHARD_LOADS: shardLoads(plan, shard) }, shard });
    const commands = lanes[lane];
    return runCommands({ commands, env, lane, shard });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`[ci-lane] ${message}\n`);
    return 2;
  }
}

if (import.meta.main) {
  runCiLane().then((code) => { process.exitCode = code; });
}
