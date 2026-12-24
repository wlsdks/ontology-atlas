/**
 * `contract-node` global setup. Several contracts start the MCP program through `mcp/src/index.js`,
 * which refuses while no built program is as new as its sources; those children
 * write nothing the test keeps, so each case failed only with "MCP child exited before response".
 * Like the `pre-push` hook, this waits for a build after a pull, then builds a missing or stale
 * program with the same command and heavy-job lock, and stops the run once, naming the fix. A run
 * whose contracts start no program does none of it.
 *
 * CI places a current program before the sweep, so there this returns before touching the disk.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chosenTestsCanStartProgram } from '../../../scripts/lib/import-graph/test-reach.mjs';
import { buildStaleServer } from '../../../scripts/mcp/server-build/build-stale-server.mjs';
import { waitForServerBuild } from '../../../scripts/mcp/server-build/wait-for-server-build.mjs';

const checkout = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const ADVICE = 'run `pnpm mcp:build-local`, then the tests again';

/** The shared scripts speak as the push hook; here they speak for the test run. */
function sayFor(lines) {
  return (line) => {
    const text = String(line).replace(/^\[pre-push\] /, '[contract-node] ').replace(/ and push again/, '');
    lines.push(text);
    console.error(text);
  };
}

const SAYS_FOR_MINUTES = 30;

/**
 * Says each minute that the program is being prepared, until `stop`. The build writes to a log and
 * may first wait for a heavy slot, and the focused checks end a step that prints nothing. It is a
 * process of its own because the build blocks this one, and it falls silent after half an hour, so
 * a build that hangs is still ended.
 */
function sayStillPreparing() {
  const script = `let minutes = 0; setInterval(() => {
    if (process.ppid !== ${process.pid} || ++minutes > ${SAYS_FOR_MINUTES}) process.exit();
    console.error("[contract-node] still preparing the MCP program (" + minutes + " min)");
  }, 60000);`;
  const speaker = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'ignore', 'inherit'] });
  return { stop: () => speaker.kill() };
}

export default async function setup(project) {
  if (process.env.CI || !chosenTestsCanStartProgram(project, checkout)) return;
  const speaker = sayStillPreparing();
  try {
    await prepareProgram();
  } finally {
    speaker.stop();
  }
}

async function prepareProgram() {
  const lines = [];
  await waitForServerBuild(checkout, { say: sayFor(lines) });
  const state = buildStaleServer(checkout, { say: sayFor(lines) });
  if (state === 'failed') {
    const log = lines.join(' ').match(/log: ([^)]+)\)/)?.[1];
    throw new Error(`The MCP program could not be built, so the contracts that start it would fail; ${ADVICE}${log ? ` (log: ${log})` : ''}.`);
  }
  if (state === 'building elsewhere') {
    throw new Error(`The MCP program is still being built after a pull, so the contracts that start it would fail; wait for it or ${ADVICE}.`);
  }
}
