/**
 * The checks of one local run in lanes that go side by side: a step that waits for a place
 * holds up no check that needs none.
 *
 * Each lane is the runner itself on its part of the commands, so a check runs, is kept and fails as it
 * does in one line. What a lane prints comes out a step at a time, and its end with the others' ends.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { takesHeavySlot } from './check-steps.mjs';

const RUNNER = fileURLToPath(new URL('../../ci/suggest-focused-checks.mjs', import.meta.url));
const NODE_TESTS = /\bnode --test\b/;
const STEP_ENDED = /^\[focused-checks\] (?:PASS|FAIL) [\d.]+s\n/m;
const WAITS = /^\[heavy-slots\] .*\n/gm;

/** The commands by what they wait for: a place for Rust, this repository's script tests, and the rest. */
export function lanesOf(commands, scripts) {
  const lanes = { rust: [], scripts: [], rest: [] };
  for (const row of commands) {
    const script = /^pnpm ([\w:-]+)$/.exec(row.command)?.[1];
    const isNodeTest = NODE_TESTS.test(row.command) || NODE_TESTS.test(scripts[script] ?? '');
    lanes[row.slow || takesHeavySlot(row.command) ? 'rust' : isNodeTest ? 'scripts' : 'rest'].push(row);
  }
  return Object.values(lanes).filter((lane) => lane.length > 0);
}

/** Passes on whole steps of a lane as they end, and what it says while it waits at once. */
function stepsOf(write) {
  let held = '';
  return {
    take(chunk) {
      held += chunk;
      for (let ended = STEP_ENDED.exec(held); ended; ended = STEP_ENDED.exec(held)) {
        const end = ended.index + ended[0].length;
        write(held.slice(0, end));
        held = held.slice(end);
      }
      held = held.replace(WAITS, (line) => { write(line); return ''; });
    },
    rest: () => held,
  };
}

/** Runs `count` lanes to their ends, each begun by `start`, and resolves the first code that is not 0. */
export async function runLanes(count, { write, start }) {
  const ends = await Promise.all(Array.from({ length: count }, async (_, at) => {
    const steps = stepsOf(write);
    const lane = start(at);
    lane.stdout.setEncoding('utf8').on('data', steps.take);
    const [code] = await once(lane, 'close');
    return { code: code ?? 1, said: steps.rest() };
  }));
  for (const { said } of ends) write(said);
  return ends.find(({ code }) => code !== 0)?.code ?? 0;
}

/** Sends a signal to each lane that still runs, with what it runs, and the same signal never twice. */
export function signalOnce(lanes, kill = process.kill) {
  const told = new Set();
  return (signal) => {
    for (const { pid, exitCode, signalCode } of lanes) {
      // The number of a lane that ended may belong to a stranger by now.
      if (exitCode !== null || signalCode !== null || told.has(`${pid} ${signal}`)) continue;
      told.add(`${pid} ${signal}`);
      try { kill(-pid, signal); } catch { /* it just ended */ }
    }
  };
}

/**
 * Ends every lane, with what it runs, when this process is told to stop or when the run that started it is
 * gone: that run waits without hearing a signal, so it dies and cannot pass one on.
 */
function endWithTheRun(lanes) {
  const end = signalOnce(lanes);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => end(signal));
  const run = process.ppid;
  setInterval(() => { if (process.ppid !== run) end('SIGTERM'); }, 500).unref();
}

if (import.meta.main) {
  const plan = process.argv[2];
  const lanes = [];
  endWithTheRun(lanes);
  process.exitCode = await runLanes(JSON.parse(readFileSync(plan, 'utf8')).length, {
    write: (text) => process.stdout.write(text),
    start(at) {
      lanes.push(spawn(process.execPath, [RUNNER, '--lane', plan, String(at)], { stdio: ['ignore', 'pipe', 'inherit'], detached: process.platform !== 'win32' }));
      return lanes.at(-1);
    },
  });
}
