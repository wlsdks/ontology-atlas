/** What the app does while nobody does anything: the page's calls, the Git programs and the CPU of a quiet while. */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { loadavg } from "node:os";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";

export const GIT_LOG = "git.log";
const REAL_GIT = "/usr/bin/git";

/** A `git` that writes down its arguments, one per line and an empty line at the end, and is then the real one. */
export const countedGit = (log) => `#!/bin/sh\n{ printf '%s\\n' "$@"; echo; } >> '${log}'\nexec ${REAL_GIT} "$@"\n`;

/** The subcommand of one run: what follows the options Git takes before it. */
export function subcommandOf(args) {
  let at = 0;
  while (at < args.length && args[at].startsWith("-")) at += args[at] === "-c" || args[at] === "-C" ? 2 : 1;
  return args[at] ?? "(none)";
}

export function countRuns(log) {
  const runs = log.split("\n\n").filter((run) => run.trim());
  return tally(runs.map((run) => subcommandOf(run.split("\n").filter(Boolean))));
}

export function tally(names) {
  const counts = new Map();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return Object.fromEntries([...counts].sort((a, b) => b[1] - a[1]));
}

/** `ps` says `12:34.56`, with hours or days in front of a longer one. */
export function cpuSeconds(time) {
  const [days, rest] = time.includes("-") ? time.split("-") : ["0", time];
  return rest.split(":").reduce((sum, part) => sum * 60 + Number(part), 0) + Number(days) * 86_400;
}

/** The page asks Rust by `fetch`, whose address ends in the command's name. The page's own `invoke` cannot be replaced. */
const COUNT_CALLS = `if(!window.walkCalls){const ask=window.fetch;window.walkCalls=[];window.fetch=function(to,...rest){const at=String(to?.url??to);if(at.startsWith("ipc:"))window.walkCalls.push(decodeURIComponent(at.split("/").pop()));return ask.call(this,to,...rest)}}
window.walkCalls.length=0;return true`;

const cpuOf = (pid) => cpuSeconds(execFileSync("/bin/ps", ["-o", "time=", "-p", String(pid)], { encoding: "utf8" }).trim());

/** Leaves the screen alone for `seconds` and says what ran meanwhile. Git's children are in the count, not in the CPU. */
export async function countIdle(drive, seconds) {
  const { app, page } = JSON.parse(await drive.send("pids"));
  const log = path.join(drive.control, GIT_LOG);
  const readLog = () => (existsSync(log) ? readFileSync(log, "utf8") : "");
  const cpu = () => ({ app: cpuOf(app), page: cpuOf(page) });
  await drive.page(COUNT_CALLS);
  const [before, from, startedAt] = [cpu(), readLog().length, Date.now()];
  const loads = [];
  while (Date.now() - startedAt < seconds * 1000) {
    loads.push(loadavg()[0]);
    await wait(Math.min(15_000, seconds * 1000 - (Date.now() - startedAt)));
  }
  const after = cpu();
  const lasted = (Date.now() - startedAt) / 1000;
  const calls = tally(await drive.page("return window.walkCalls"));
  const share = (name) => Number(((100 * (after[name] - before[name])) / lasted).toFixed(2));
  return {
    seconds: Math.round(lasted),
    calls: { total: Object.values(calls).reduce((sum, count) => sum + count, 0), ...calls },
    git: existsSync(log) ? countRuns(readLog().slice(from)) : `not counted; start the walker with --count-git`,
    cpuPercentOfACore: { app: share("app"), page: share("page") },
    load: { least: Math.min(...loads), most: Math.max(...loads) },
  };
}
