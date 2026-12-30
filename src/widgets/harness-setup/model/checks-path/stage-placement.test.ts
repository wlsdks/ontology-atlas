import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { classifyCommand, shellCommands, usesCommand } from './shell-commands';
import { jobWhen, workflowPlaces } from './stage-placement';
import { workflowFacts } from './workflow-facts';

const FIXTURES = join(__dirname, '../../../../../tests/fixtures/harness-checks-path/workflows');
const reader = {
  commands: (text: string) =>
    shellCommands(text).map((command) => classifyCommand(command, { checkScripts: new Set<string>(), declare: () => null })),
  uses: usesCommand,
};
const facts = new Map(
  readdirSync(FIXTURES).map((file) => [file, workflowFacts(`.github/workflows/${file}`, readFileSync(join(FIXTURES, file), 'utf8'), reader)]),
);

function places(file: string) {
  const workflow = facts.get(file);
  if (!workflow?.readable) throw new Error(`${file} is not readable`);
  return { workflow, places: workflowPlaces(workflow) };
}

const stagesOf = (file: string) => {
  const { places: found } = places(file);
  return Object.entries(found)
    .filter(([, when]) => when !== null)
    .map(([place]) => place);
};

describe('workflowPlaces', () => {
  it.each([
    ['pull-request.yml', ['pullRequest', 'onMain']],
    ['path-filters.yml', ['pullRequest']],
    ['target-and-queue.yml', ['pullRequest']],
    ['push-any.yml', ['pullRequest', 'onMain']],
    ['push-tags.yml', ['release']],
    ['push-main-and-tags.yml', ['onMain', 'release']],
    ['release.yml', ['release']],
    ['schedule.yml', ['onMain']],
    ['dispatch-only.yml', ['release']],
    ['call-only.yml', ['release']],
    ['job-conditions.yml', ['pullRequest', 'onMain']],
    ['marks.yml', ['pullRequest']],
  ])('places %s in exactly the stages its triggers give', (file, expected) => {
    expect(stagesOf(file)).toEqual(expected);
  });

  it.each([
    ['[main]', ['pullRequest']],
    ['["wip/**"]', ['pullRequest', 'onMain']],
  ])('reads whether branches-ignore %s leaves main out', (ignored, expected) => {
    const workflow = workflowFacts('.github/workflows/push.yml', `on:\n  push:\n    branches-ignore: ${ignored}\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: node --test\n`, reader);
    if (!workflow.readable) throw new Error('not readable');
    expect(Object.entries(workflowPlaces(workflow)).flatMap(([place, when]) => (when ? [place] : []))).toEqual(expected);
  });

  it('adds "or by hand" for an extra dispatch, but not when dispatch is the only trigger', () => {
    expect(places('pull-request.yml').places.pullRequest).toMatchObject({ events: ['pull_request'], byHand: true });
    expect(places('pull-request.yml').places.onMain).toMatchObject({ events: ['push'], branches: ['main'], byHand: true });
    expect(places('dispatch-only.yml').places.release).toMatchObject({ events: ['workflow_dispatch'], byHand: false });
  });

  it('carries the path filters of the triggers that place it', () => {
    expect(places('path-filters.yml').places.pullRequest).toMatchObject({
      events: ['pull_request'],
      paths: ['src-tauri/**', 'mcp/**', 'rust-toolchain.toml'],
      pathsIgnore: ['docs/**'],
    });
    expect(places('target-and-queue.yml').places.pullRequest).toMatchObject({ events: ['pull_request_target', 'merge_group'], paths: [] });
  });

  it('leaves a workflow no stage names unplaced', () => {
    const workflow = workflowFacts('.github/workflows/issues.yml', 'on: issues\njobs: {}\n', reader);
    if (!workflow.readable) throw new Error('unreadable');
    expect(workflowPlaces(workflow)).toEqual({ pullRequest: null, onMain: null, release: null });
  });
});

describe('jobWhen', () => {
  const { workflow, places: found } = places('job-conditions.yml');
  const job = (id: string) => workflow.jobs.find((entry) => entry.id === id)!;

  it.each([
    ['push-only', false, true],
    ['not-push', true, false],
    ['canary', false, true],
    ['other', true, true],
    ['status', true, true],
  ])('applies the event-name part of %s', (id, inPullRequest, onMain) => {
    expect(jobWhen(job(id), found.pullRequest) !== null).toBe(inPullRequest);
    expect(jobWhen(job(id), found.onMain) !== null).toBe(onMain);
  });
});
