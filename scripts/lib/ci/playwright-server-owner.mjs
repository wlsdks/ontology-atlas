/**
 * Who serves the port Playwright is about to reuse. `reuseExistingServer` accepts any listening
 * process, so a spec could measure another worktree's or project's server. The config asks this
 * module first and refuses a server whose working directory is outside this checkout.
 */

import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { sep } from 'node:path';

function run(bin, args) {
  try {
    return execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

const real = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

/**
 * The working directory of the process listening on `host:port`, or null when
 * nothing listens or it cannot be read. The host matters: a server on `[::1]`
 * does not answer `127.0.0.1`, and Playwright then starts its own.
 */
export function listenerDirectory(host, port, exec = run) {
  const address = host === 'localhost' ? `:${port}` : `@${host}:${port}`;
  const pid = exec('lsof', ['-nP', `-iTCP${address}`, '-sTCP:LISTEN', '-t']).split('\n')[0];
  if (!pid) return null;
  const cwd = exec('lsof', ['-a', '-p', pid, '-d', 'cwd', '-Fn'])
    .split('\n')
    .find((line) => line.startsWith('n'));
  return cwd ? cwd.slice(1) : null;
}

/** A refusal message when the server Playwright would reuse belongs to another directory, else null. */
export function foreignServer(host, port, checkout, exec = run) {
  const owner = listenerDirectory(host, port, exec);
  if (!owner) return null;
  const root = real(checkout);
  const directory = real(owner);
  if (directory === root || directory.startsWith(root + sep)) return null;
  return `${host}:${port} is served from ${owner}, not this checkout (${checkout}); Playwright would test that server. `
    + `Stop it or run with PLAYWRIGHT_BASE_URL=http://127.0.0.1:<free port>.`;
}

/** Whether `host:port` is free or served from this checkout, so Playwright may serve or reuse it there. */
function usable(host, port, checkout, exec) {
  return listenerDirectory(host, port, exec) === null || foreignServer(host, port, checkout, exec) === null;
}

/** A start inside 3400-3998 that differs between checkouts, so two of them rarely probe the same pair first. */
function checkoutOffset(checkout) {
  let hash = 0;
  for (const char of real(checkout)) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return 3400 + (hash % 300) * 2;
}

/**
 * The port for the app server (and the site server one above it when `pair`): the default when it is
 * free or this checkout's, else the first usable one from a start this checkout derives, so a run never
 * fails or measures another session's server because that session took the default.
 */
export function pickPort({ host, preferred, pair, checkout, exec = run }) {
  const fits = (port) => usable(host, port, checkout, exec) && (!pair || usable(host, port + 1, checkout, exec));
  if (fits(preferred)) return preferred;
  const start = checkoutOffset(checkout);
  for (let step = 0; step < 300; step += 1) {
    const port = 3400 + ((start - 3400 + step * 2) % 600);
    if (fits(port)) return port;
  }
  return null;
}
