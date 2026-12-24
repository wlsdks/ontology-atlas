/**
 * Rebuilds the `site-data` program when a Rust source is newer than it, before any test asks it. A
 * refused question left the screen loading, so each case waited out its time limit and a run of
 * them looked hung. A missing or stale program is first taken from this clone's store of builds of
 * the same sources (`restoreSiteData`), which takes well under a second. A checkout that never built
 * it and finds none stored is left alone: most test files never ask it, and one that does fails at
 * once (`vitest.setup.ts`). A run whose tests start no program leaves a stale one as it is: the build
 * takes minutes of processor time. CI places a current program before the tests.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { heavyArgs } from '../lib/heavy-slots.mjs';
import { chosenTestsCanStartProgram } from '../lib/import-graph/test-reach.mjs';
import { SITE_DATA_BUILD_COMMAND, siteDataProgramPath, siteDataRefusal } from './build-site-data.mjs';
import { restoreSiteData } from './site-data-store.mjs';

const CHECKOUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Whether the tests can start: true, or false when the program stayed stale. */
export async function refreshSiteData(root, { build, restore = restoreSiteData, isAsked = () => true, env = process.env, say = console.error }) {
  if (env.CI) return true;
  const missing = !existsSync(siteDataProgramPath(root));
  const refusal = missing ? null : siteDataRefusal(root);
  if (!missing && refusal === null) return true;
  if (restore(root, { env }) === 'restored') {
    say("[site-data] Placed this clone's build of the same sources before the tests");
    return true;
  }
  if (missing || !isAsked()) return true;
  say(`[site-data] ${refusal.split(';')[0]}; building it before the tests`);
  return (await build(root)) === 0;
}

const buildInSlot = (root) => new Promise((resolve) => {
  const child = spawn(process.execPath, heavyArgs(SITE_DATA_BUILD_COMMAND), { cwd: root, stdio: 'inherit' });
  child.on('error', () => resolve(1));
  child.on('exit', (code) => resolve(code ?? 1));
});

export default async function setup(project) {
  if (!await refreshSiteData(CHECKOUT, { build: buildInSlot, isAsked: () => chosenTestsCanStartProgram(project, CHECKOUT) })) {
    throw new Error(`The site-data program could not be built, so the tests that ask it would fail; run \`${SITE_DATA_BUILD_COMMAND}\`.`);
  }
}
