import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join, sep } from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

import { runsJourneysOnly } from '../../../playwright.config';
import { buildImpactPlan, encodePlan } from '../../../scripts/ci/classify-change.mjs';
import { commandsForLane } from '../../../scripts/ci/run-ci-lane.mjs';
import { POST_MERGE_SPECS } from '../../e2e/post-merge-specs';

/**
 * The browser suite's scope: a whole run (nightly, release gate) runs the journeys, and a
 * measurement spec runs when a change maps to it. Asked of the planner and of Playwright's own
 * discovery, never of the workflow's text.
 */

const ROOT = process.cwd();
const E2E_DIR = join(ROOT, 'tests', 'e2e');

/**
 * Tests in the whole run. It may only fall: a new screen test must be a journey a person takes,
 * so raising this number is a choice a reviewer sees. Lower it when tests leave.
 */
const WHOLE_RUN_TESTS = 759;

const MEASURED_SOURCE = 'src/widgets/ontology-map/morph/layout-morph.ts';
const ITS_MEASUREMENT = 'map/frame-loop/map-layout-morph.spec.ts';

const measurements = new Set<string>(POST_MERGE_SPECS);
const specsOnDisk = readdirSync(E2E_DIR, { recursive: true })
  .map((entry) => String(entry).split(sep).join('/'))
  .filter((entry) => entry.endsWith('.spec.ts'));

type ListedSuite = { specs?: { file: string; tests: unknown[] }[]; suites?: ListedSuite[] };

function* listedSpecs(suite: ListedSuite): Generator<{ file: string; tests: unknown[] }> {
  yield* suite.specs ?? [];
  for (const child of suite.suites ?? []) yield* listedSpecs(child);
}

/** What Playwright would run under this plan, as `run-playwright-ci.mjs` discovers it. */
function listUnder(plan: unknown): { files: Set<string>; tests: number } {
  const listed = spawnSync(process.execPath, [join(ROOT, 'node_modules/@playwright/test/cli.js'), 'test', '--list', '--reporter=json'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, CI: '1', PLAYWRIGHT_STATIC: '1', CI_IMPACT_PLAN: encodePlan(plan) },
  });
  if (listed.status !== 0) throw new Error(`playwright --list failed: ${listed.stderr}`);
  const specs = [...listedSpecs(JSON.parse(listed.stdout) as ListedSuite)];
  return { files: new Set(specs.map((spec) => spec.file)), tests: specs.reduce((sum, spec) => sum + spec.tests.length, 0) };
}

describe('a whole run runs the journeys and leaves the measurements out', () => {
  const wholeRunPlan = buildImpactPlan({ forceFull: true });
  let wholeRun: { files: Set<string>; tests: number };
  beforeAll(() => {
    wholeRun = listUnder(wholeRunPlan);
  }, 120_000);

  it('reads the plan as a whole run', () => {
    expect(runsJourneysOnly({ CI_IMPACT_PLAN: encodePlan(wholeRunPlan) })).toBe(true);
  });

  it('lists every spec but the measurements, and no measurement', () => {
    expect(measurements.size, 'the measurement lists are empty, so this would pass over nothing').toBeGreaterThan(40);
    expect([...measurements].filter((file) => wholeRun.files.has(file))).toEqual([]);
    expect(specsOnDisk.filter((file) => !measurements.has(file) && !wholeRun.files.has(file))).toEqual([]);
  });

  it('holds exactly the tests its baseline counts', () => {
    expect(
      wholeRun.tests,
      wholeRun.tests > WHOLE_RUN_TESTS
        ? `the whole run grew to ${wholeRun.tests} tests: a measurement belongs in post-merge-specs.ts, logic in a unit test; raise WHOLE_RUN_TESTS only for a journey`
        : `the whole run fell to ${wholeRun.tests} tests: lower WHOLE_RUN_TESTS to match`,
    ).toBe(WHOLE_RUN_TESTS);
  });
});

describe('a measurement runs when a change maps to it', () => {
  const plan = buildImpactPlan({ files: [MEASURED_SOURCE] });

  it('the planner names the measurement for a change to the code it measures', () => {
    expect(plan.lanes.e2e.mode).toBe('targeted');
    expect(plan.lanes.e2e.specs).toContain(`tests/e2e/${ITS_MEASUREMENT}`);
  });

  it('the dispatched shard runs it, under a plan that is not a whole run', () => {
    const [command] = commandsForLane({ lane: 'e2e', plan, base: null, shard: '1/1', prebuilt: true });
    expect(command).toContain(`--only=${ITS_MEASUREMENT}`);
    expect(runsJourneysOnly({ CI_IMPACT_PLAN: encodePlan(plan) })).toBe(false);
  });

  it('runs every spec where no plan is set, as pnpm checks:changed does', () => {
    expect(runsJourneysOnly({})).toBe(false);
  });

  it('runs every measurement in the weekly measured run, a whole run that says so', () => {
    const wholeRun = encodePlan(buildImpactPlan({ forceFull: true }));
    expect(runsJourneysOnly({ CI_IMPACT_PLAN: wholeRun, PLAYWRIGHT_MEASUREMENTS: '1' })).toBe(false);
  });
});
