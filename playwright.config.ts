import { existsSync } from 'node:fs';

import { defineConfig, type Project } from '@playwright/test';

import { POST_MERGE_SPECS, UNTIMED_SPECS } from './tests/e2e/post-merge-specs';
import { WEBSITE_SPECS } from './tests/e2e/website-specs';
import { APP_FOLDER, SITE_FOLDER } from './scripts/lib/web/built-folders.mjs';
import { foreignServer, pickPort } from './scripts/lib/ci/playwright-server-owner.mjs';

const servesBuiltFolders = Boolean(process.env.PLAYWRIGHT_STATIC);
const isCI = process.env.CI === 'true' || process.env.CI === '1';
// The built folders get their own ports so they never reuse a dev server left on 3100. Locally, when another
// checkout holds the default, the run takes a free pair of its own and passes it to its workers through the
// environment; a named PLAYWRIGHT_BASE_URL is kept and still refused below if another checkout serves it.
if (!isCI && !process.env.PLAYWRIGHT_BASE_URL) {
  const preferred = servesBuiltFolders ? 3110 : 3100;
  const pair = servesBuiltFolders && !process.env.PLAYWRIGHT_SITE_BASE_URL && !process.env.PLAYWRIGHT_SURFACE;
  const port = pickPort({ host: '127.0.0.1', preferred, pair, checkout: process.cwd() });
  if (port == null) throw new Error('No free port pair between 3400 and 3999 for Playwright; stop a server you no longer need.');
  process.env.PLAYWRIGHT_BASE_URL = `http://127.0.0.1:${port}`;
}
const baseURL = process.env.PLAYWRIGHT_BASE_URL || (servesBuiltFolders ? 'http://127.0.0.1:3110' : 'http://127.0.0.1:3100');
const appOrigin = new URL(baseURL);
// Against the dev server one origin serves both surfaces. Against the built folders the website host and the
// installed app are two servers, so they are two origins: the site folder one port above the app folder, unless named.
const siteOrigin = process.env.PLAYWRIGHT_SITE_BASE_URL
  ? new URL(process.env.PLAYWRIGHT_SITE_BASE_URL)
  : servesBuiltFolders
    ? new URL(`${appOrigin.protocol}//${appOrigin.hostname}:${Number(appOrigin.port || 80) + 1}`)
    : appOrigin;
// `PLAYWRIGHT_SURFACE=app|site` serves and runs one surface alone at `PLAYWRIGHT_BASE_URL`, for a machine whose
// sessions each own one port; unset, a run serves both.
const onlySurface = servesBuiltFolders ? process.env.PLAYWRIGHT_SURFACE || undefined : undefined;
if (onlySurface !== undefined && onlySurface !== 'app' && onlySurface !== 'site') {
  throw new Error(`PLAYWRIGHT_SURFACE is "${onlySurface}"; expected "app" or "site".`);
}
if (onlySurface === 'site') siteOrigin.port = appOrigin.port;
const runsApp = onlySurface !== 'site';
const runsSite = onlySurface !== 'app';
// Vite binds `localhost` to 127.0.0.1 alone, but Node-side requests (`route.fetch`, `page.request`) try ::1 first.
const hostFor = (origin: URL) => (origin.hostname === 'localhost' ? '::1' : origin.hostname);

// Locally Playwright reuses whatever already listens on the port; refuse one
// that another worktree or project started.
for (const origin of new Set([appOrigin, siteOrigin])) {
  const foreignServerMessage = process.env.CI ? null : foreignServer(origin.hostname, origin.port || '80', process.cwd());
  if (foreignServerMessage) throw new Error(foreignServerMessage);
}
if (!process.env.CI && servesBuiltFolders) {
  const missing = [
    ...(runsApp && !existsSync(`${APP_FOLDER}/index.html`) ? [APP_FOLDER] : []),
    ...(runsSite && !existsSync(`${SITE_FOLDER}/index.html`) ? [SITE_FOLDER] : []),
  ];
  if (missing.length > 0) throw new Error(`PLAYWRIGHT_STATIC=1 serves ${missing.join(' and ')}, which ${missing.length > 1 ? 'are' : 'is'} missing: run \`pnpm build\` first.`);
}

/** A Mac, 121 tests: 2 workers 119 s, 4 75 s, 6 no faster. GitHub's Linux, 58 tests: 2 126 to 165 s, 4 105 to 147 s. */
const STATIC_WORKERS = 4;

export function resolvePlaywrightWorkers(
  env: Record<string, string | undefined>,
): number {
  const requested = Number(env.PLAYWRIGHT_WORKERS);
  if (Number.isInteger(requested) && requested > 0) return requested;
  return env.PLAYWRIGHT_STATIC === '1' ? STATIC_WORKERS : 1;
}

/**
 * A whole run (the impact plan's browser mode `full`) runs the journeys alone: the measurement
 * specs measure in Chromium what the Mac app draws in WebKit, so they run when a change maps to
 * them. A whole run dispatched with `measure` sets `PLAYWRIGHT_MEASUREMENTS=1` and runs them all.
 */
export function runsJourneysOnly(env: Record<string, string | undefined>): boolean {
  if (!env.CI_IMPACT_PLAN || env.PLAYWRIGHT_MEASUREMENTS === '1') return false;
  // The planner's `encodeLanePlan`, read here without importing the planner: a config loaded from
  // outside the repository compiles to CommonJS, where the planner's `import.meta` cannot load.
  const plan = JSON.parse(Buffer.from(env.CI_IMPACT_PLAN, 'base64url').toString('utf8'));
  return plan?.lanes?.e2e?.mode === 'full';
}

/**
 * `PLAYWRIGHT_PROBES=1` runs the measuring probes (`*.probe.ts`) alone, one at a time: they write
 * figures for a script to compare rather than check a journey, so no other run collects them.
 */
const runsProbes = process.env.PLAYWRIGHT_PROBES === '1';

const globs = (files: readonly string[]) => files.map((file) => `**/${file}`);
const inBoth = POST_MERGE_SPECS.filter((file) => (WEBSITE_SPECS as readonly string[]).includes(file));
const appMeasurements = POST_MERGE_SPECS.filter((file) => !inBoth.includes(file));
const isUntimed = (file: string) => (UNTIMED_SPECS as readonly string[]).includes(file);
const journeysOnly = runsJourneysOnly(process.env);

/** The journeys and the probes start with the talk hidden, as a person who put it away has it; `test.use({ storageState: { cookies: [], origins: [] } })` starts as on a new computer. */
const talkHidden = { cookies: [], origins: [{ origin: new URL(appOrigin.origin).origin, localStorage: [{ name: 'atlas.talk.open', value: 'off' }] }] };

function projects(): Project[] {
  if (runsProbes) return [{ name: 'probe', testMatch: '**/*.probe.ts', workers: 1, use: { baseURL: appOrigin.origin, storageState: talkHidden } }];
  const app: Project[] = [
    // The journeys run under reduced motion, as the app honours it everywhere but the camera a person
    // drives, so no spec waits out an animation; a spec that must see motion opts back in with
    // `test.use({ contextOptions: { reducedMotion: 'no-preference' } })`.
    {
      name: 'smoke',
      testIgnore: globs([...POST_MERGE_SPECS, ...WEBSITE_SPECS]),
      use: { baseURL: appOrigin.origin, storageState: talkHidden, contextOptions: { reducedMotion: 'reduce' } },
    },
    // Playwright starts files in project order, so this stands before `post-merge`: by the time the
    // timed specs start, at most the last files of the parallel projects still run beside them.
    { name: 'post-merge-untimed', testMatch: globs(appMeasurements.filter(isUntimed)), use: { baseURL: appOrigin.origin, storageState: talkHidden } },
    {
      name: 'post-merge',
      testMatch: globs(appMeasurements.filter((file) => !isUntimed(file))),
      // These specs sample time or frames, so outside CI no two of them run at once.
      ...(isCI ? {} : { workers: 1 }),
      use: { baseURL: appOrigin.origin, storageState: talkHidden },
    },
  ];
  const site: Project[] = [
    { name: 'website', testMatch: globs(WEBSITE_SPECS), testIgnore: globs(POST_MERGE_SPECS), use: { baseURL: siteOrigin.origin } },
    {
      name: 'website-post-merge',
      testMatch: globs(inBoth),
      ...(isCI ? {} : { workers: 1 }),
      use: { baseURL: siteOrigin.origin },
    },
  ];
  const measures = (project: Project) => ['post-merge', 'post-merge-untimed', 'website-post-merge'].includes(project.name ?? '');
  return [...(runsApp ? app : []), ...(runsSite ? site : [])].filter((project) => !(journeysOnly && measures(project)));
}

/** What serves each surface: the dev server for both at once, or one static server per built folder. */
function webServers() {
  if (!servesBuiltFolders) {
    return {
      // Runs the predev step (docs vault and messages) before Vite, which the `dev` script does itself.
      command: `pnpm predev && pnpm exec vite --host ${hostFor(appOrigin)} --port ${appOrigin.port} --strictPort`,
      // A save in this checkout changes nothing under a running test. To edit between runs of one server, start
      // `pnpm dev` and name it in `PLAYWRIGHT_BASE_URL`.
      env: { ATLAS_DEV_SERVER_WATCH: 'off' },
      url: appOrigin.origin,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    };
  }
  const serve = (origin: URL, folder: string, fallback: string | null) => ({
    command: `node scripts/web/serve-built-folder.mjs --dir=${folder} --host=${hostFor(origin)} --port=${origin.port}${fallback ? ` --fallback=${fallback}` : ''}`,
    url: origin.origin,
    reuseExistingServer: false,
    timeout: 120_000,
  });
  return [
    // Tauri answers a path the app folder lacks with its one document; the website host answers 404.html.
    ...(runsApp ? [serve(appOrigin, APP_FOLDER, 'index.html')] : []),
    ...(runsSite ? [serve(siteOrigin, SITE_FOLDER, null)] : []),
  ];
}

function browserArguments(): string[] {
  // Without it Chromium on Linux rounds each letter's width to a whole pixel, so text is wider than on a Mac.
  if (process.platform === 'linux') return ['--font-render-hinting=none'];
  // Chromium draws WebGL on the processor when headless; on a Mac its graphics chip does the same
  // drawing for a third less processor time. A CI runner has no such chip to rely on.
  if (process.platform === 'darwin' && !isCI) return ['--use-angle=metal'];
  return [];
}

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: false,
  forbidOnly: isCI,
  // The dev server stays sequential because Vite transforms a module on its first request. The read-only
  // built folders have no such race.
  workers: resolvePlaywrightWorkers(process.env),
  // CI retries absorb runner variance but remain visible in the report; true regressions fail
  // after every attempt. Local runs keep retries at zero so flakiness is exposed directly.
  retries: isCI ? 2 : 0,
  reporter: [['list']],
  /**
   * Journeys and measurements, each on the surface it reads: five projects, two lists. The app's
   * measurements are two projects, so only the specs that sample time or frames run one at a time.
   *
   * `tests/e2e/post-merge-specs.ts` draws the boundary between the gate and the measurements (why is
   * documented there), and `tests/e2e/website-specs.ts` the one between the website's pages and the app's
   * screens. Here we only cut the two lists across each other; a new spec in neither list is an app journey
   * in the gate. A website project reads the site folder, the others the app folder.
   *
   * `pnpm exec playwright test` without filters runs every project. A whole run leaves the
   * measurements out (`runsJourneysOnly`). A planned dispatch runs its mapped specs and the merge smoke set
   * (`scripts/ci/merge-smoke-specs.mjs`) by file.
   * Verify wiring is alive via `tests/contract/ci-gates/e2e-suite-split.contract.test.ts`.
   */
  projects: projects(),
  outputDir: 'output/playwright/test-results',
  use: {
    baseURL,
    /*
     * Fail a press that never lands in 15 s, naming what it waited for; the default action timeout is
     * 0 (unlimited). 15 s equals `expect.timeout` and absorbs on-demand compilation locally (10 s
     * failed sporadically). A slower step says so at its call site.
     */
    actionTimeout: 15_000,
    headless: true,
    launchOptions: { args: browserArguments() },
    trace: isCI ? 'on-first-retry' : 'off',
    video: 'off',
    screenshot: 'off',
  },
  // Without webServer, CI cannot connect to baseURL. Locally the dev server is reused when one already
  // listens on the port; the built folders are always served fresh.
  webServer: webServers(),
});
