/**
 * The line before a heavy place: who came first goes first. `lockf` lets any of its waiters in, and a
 * step was seen overtaken by one that came minutes later.
 *
 * A waiter writes one file, named by when it came, and again each time it looks; only the first may try.
 * A waiter ended by a signal leaves its file, and its process number may be in use again.
 */
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { cpus } from 'node:os';
import path from 'node:path';

const LOOKS_AGAIN_MS = 250;
const LEFT_MS = 30_000;
const TELLS_AGAIN_MS = 60_000;
const ANNOUNCE_AFTER_MS = 200;
/** So long a step that started is counted by what it is known to use, until the computer shows it. */
const SETTLES_MS = 4000;
const LOOKS_OVER_MS = 500;
const MEMORY_LEFT_PERCENT = 25;

let tickets = 0;

export function processAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

function joinLine(directory, line) {
  const folder = path.join(directory, `line-${line}`);
  mkdirSync(folder, { recursive: true });
  tickets += 1;
  const name = `${String(Date.now()).padStart(15, '0')}-${process.pid}-${String(tickets).padStart(6, '0')}`;
  const stay = () => writeFileSync(path.join(folder, name), '');
  const stillLooks = (other) => Date.now() - (statSync(path.join(folder, other), { throwIfNoEntry: false })?.mtimeMs ?? 0) < LEFT_MS;
  const before = () => {
    stay();
    return readdirSync(folder).sort().filter((other) => {
      if (other >= name) return false;
      if (processAlive(Number(other.split('-')[1])) && stillLooks(other)) return true;
      rmSync(path.join(folder, other), { force: true });
      return false;
    }).length;
  };
  stay();
  return { before, leave: () => rmSync(path.join(folder, name), { force: true }) };
}

/** Awaits what `attempt` gives once this process is first in `line`; null after `waitMs`. */
export async function inLine({ directory, line, attempt, waitMs, onWait = () => {} }) {
  const place = joinLine(directory, line);
  process.on('exit', place.leave);
  const started = Date.now();
  let tellAt = started + ANNOUNCE_AFTER_MS;
  try {
    for (;;) {
      const before = place.before();
      const taken = before === 0 ? await attempt() : null;
      if (taken) return taken;
      const now = Date.now();
      if (now - started >= waitMs) return null;
      if (now >= tellAt) {
        onWait({ before, waitedMs: now - started });
        tellAt = now + TELLS_AGAIN_MS;
      }
      await new Promise((resolve) => { setTimeout(resolve, LOOKS_AGAIN_MS); });
    }
  } finally {
    process.off('exit', place.leave);
    place.leave();
  }
}

const ticks = () => cpus().reduce((sum, { times }) => {
  const used = times.user + times.nice + times.sys + times.irq;
  return { used: sum.used + used, all: sum.all + used + times.idle };
}, { used: 0, all: 0 });

function memoryLeftPercent() {
  if (process.platform !== 'darwin') return 100;
  const level = Number.parseInt(spawnSync('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_level'], { encoding: 'utf8' }).stdout, 10);
  return Number.isInteger(level) ? level : 0;
}

/**
 * Whether the computer, whoever uses it, has room for a step of `needs` cores beside `others`, each
 * with its own and when it started, and keeps a sixth of itself free: 3 of 18 cores, where a third kept
 * nearly every step waiting, since light checks alone used 11.5 in the median (2027-01-02). It looks at
 * the time since it last answered, so it is asked again.
 */
export function roomWatch({ cores = cpus().length, read = ticks, memory = memoryLeftPercent, now = Date.now } = {}) {
  let last = { ...read(), at: now() };
  return (needs, others) => {
    const seen = { ...read(), at: now() };
    if (seen.at - last.at < LOOKS_OVER_MS) return false;
    const busy = (cores * (seen.used - last.used)) / Math.max(1, seen.all - last.all);
    last = seen;
    const notShownYet = others.filter((one) => seen.at - one.startedAt < SETTLES_MS).reduce((sum, one) => sum + one.needs, 0);
    return busy + notShownYet + needs <= (cores * 5) / 6 && memory() >= MEMORY_LEFT_PERCENT;
  };
}
