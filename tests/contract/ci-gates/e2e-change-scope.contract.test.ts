import { readdirSync } from 'node:fs';
import { join, sep } from 'node:path';

import type { Project } from '@playwright/test';
import { describe, expect, it, vi } from 'vitest';

import { runsJourneysOnly } from '../../../playwright.config';
import { buildImpactPlan, encodePlan } from '../../../scripts/ci/classify-change.mjs';
import { commandsForLane } from '../../../scripts/ci/run-ci-lane.mjs';
import { POST_MERGE_SPECS } from '../../e2e/post-merge-specs';

/**
 * The browser suite's scope: a whole run (nightly, release gate) runs the journeys, and a
 * measurement spec runs when a change maps to it. Asked of the planner and of the projects the
 * Playwright config declares under each plan, never of the workflow's text.
 */

const E2E_DIR = join(process.cwd(), 'tests', 'e2e');
const MEASURED_SOURCE = 'src/widgets/ontology-map/morph/layout-morph.ts';
const ITS_MEASUREMENT = 'map/frame-loop/map-layout-morph.spec.ts';

const measurements = new Set<string>(POST_MERGE_SPECS);
const specsOnDisk = readdirSync(E2E_DIR, { recursive: true })
  .map((entry) => String(entry).split(sep).join('/'))
  .filter((entry) => entry.endsWith('.spec.ts'));
const wholeRunPlan = encodePlan(buildImpactPlan({ forceFull: true }));

/** The projects `playwright.config.ts` declares when CI loads it with this environment. */
async function projectsUnder(env: Record<string, string>): Promise<Project[]> {
  vi.resetModules();
  for (const [name, value] of Object.entries({ CI: '1', CI_IMPACT_PLAN: '', PLAYWRIGHT_MEASUREMENTS: '', PLAYWRIGHT_SURFACE: '', ...env })) {
    vi.stubEnv(name, value);
  }
  try {
    const { default: config } = await import('../../../playwright.config');
    return config.projects ?? [];
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
  }
}

/** Specs on disk some project selects; projects name each spec by its exact path behind a double-star prefix. */
function specsRunBy(projects: Project[]): Set<string> {
  const selects = (patterns: unknown, file: string) =>
    [patterns].flat().some((pattern) => {
      expect(pattern, 'a project names its specs by exact path').toMatch(/^\*\*\/[^*?{}[\]]+$/);
      return (pattern as string).slice(3) === file;
    });
  const runs = (project: Project, file: string) =>
    (project.testMatch === undefined || selects(project.testMatch, file)) && !(project.testIgnore !== undefined && selects(project.testIgnore, file));
  return new Set(specsOnDisk.filter((file) => projects.some((project) => runs(project, file))));
}

describe('a whole run runs the journeys and leaves the measurements out', () => {
  it('reads the plan as a whole run', () => {
    expect(runsJourneysOnly({ CI_IMPACT_PLAN: wholeRunPlan })).toBe(true);
  });

  it('runs every spec but the measurements, and no measurement', async () => {
    expect(measurements.size, 'the measurement list is empty, so this would pass over nothing').toBeGreaterThan(0);
    const run = specsRunBy(await projectsUnder({ CI_IMPACT_PLAN: wholeRunPlan }));
    expect([...measurements].filter((file) => run.has(file))).toEqual([]);
    expect(specsOnDisk.filter((file) => !measurements.has(file) && !run.has(file))).toEqual([]);
  });
});

describe('a measurement runs when a change maps to it', () => {
  const plan = buildImpactPlan({ files: [MEASURED_SOURCE] });

  it('the planner names the measurement for a change to the code it measures', () => {
    expect(plan.lanes.e2e.mode).toBe('targeted');
    expect(plan.lanes.e2e.specs).toContain(`tests/e2e/${ITS_MEASUREMENT}`);
  });

  it('the dispatched shard runs it, under a plan that is not a whole run', async () => {
    const [command] = commandsForLane({ lane: 'e2e', plan, base: null, shard: '1/1', prebuilt: true });
    expect(command).toContain(`--only=${ITS_MEASUREMENT}`);
    expect(runsJourneysOnly({ CI_IMPACT_PLAN: encodePlan(plan) })).toBe(false);
    expect(specsRunBy(await projectsUnder({ CI_IMPACT_PLAN: encodePlan(plan) })).has(ITS_MEASUREMENT)).toBe(true);
  });

  it('runs every spec where no plan is set, as pnpm checks:changed does', async () => {
    expect(runsJourneysOnly({})).toBe(false);
    expect([...specsRunBy(await projectsUnder({}))].sort()).toEqual([...specsOnDisk].sort());
  });

  it('runs every measurement in the weekly measured run, a whole run that says so', async () => {
    expect(runsJourneysOnly({ CI_IMPACT_PLAN: wholeRunPlan, PLAYWRIGHT_MEASUREMENTS: '1' })).toBe(false);
    const run = specsRunBy(await projectsUnder({ CI_IMPACT_PLAN: wholeRunPlan, PLAYWRIGHT_MEASUREMENTS: '1' }));
    expect([...measurements].filter((file) => !run.has(file))).toEqual([]);
  });
});
