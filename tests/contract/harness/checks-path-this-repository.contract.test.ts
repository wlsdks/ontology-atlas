import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { buildChecksPath } from '@/widgets/harness-setup/model/checks-path/build-checks-path';
import type { JobRow } from '@/widgets/harness-setup/model/checks-path/checks-path-types';

/**
 * Over this checkout, the Checks path can tell every pull-request job: the generated
 * `.github/check-programs.yml` declares what each lane program runs, so no job sits under Can't
 * tell, and every job that runs `run-ci-lane.mjs` is judged against pre-push. Derived, no counts.
 */

const ROOT = join(import.meta.dirname, '..', '..', '..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const CHECK_SCRIPT = /^(lint|test|typecheck)(:|$)/;

function thisRepository() {
  const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts;
  return buildChecksPath({
    gitHookTexts: new Map(readdirSync(join(ROOT, '.githooks')).map((name) => [name, read(`.githooks/${name}`)])),
    workflowTexts: new Map(
      readdirSync(join(ROOT, '.github/workflows'))
        .filter((name) => /\.ya?ml$/.test(name))
        .map((name) => [`.github/workflows/${name}`, read(`.github/workflows/${name}`)]),
    ),
    checkScriptCommands: new Map(Object.entries(scripts).filter(([name]) => CHECK_SCRIPT.test(name))),
    agentHookCommands: [],
    checkProgramsFile: existsSync(join(ROOT, '.github/check-programs.yml'))
      ? { path: '.github/check-programs.yml', text: read('.github/check-programs.yml') }
      : null,
    host: 'macos',
    editCount: 0,
  });
}

describe('the Checks path over this repository', () => {
  const path = thisRepository();
  const pullRequest = path.stages.find((stage) => stage.id === 'pullRequest')!;
  const jobs = pullRequest.groups.flatMap((group) => group.rows.filter((row): row is JobRow => row.kind === 'job'));

  it('reads the programs file and lists pull-request jobs', () => {
    expect(path.programs.state).toBe('read');
    expect(jobs.length).toBeGreaterThan(0);
  });

  it('leaves no pull-request job under Can\'t tell', () => {
    expect(jobs.filter((job) => job.verdict.mark === 'cantTell').map((job) => job.id)).toEqual([]);
  });

  it('judges every lane job against what runs before push', () => {
    const laneJobs = jobs.filter((job) => job.commands.some((command) => command.written.includes('scripts/ci/run-ci-lane.mjs')));
    expect(laneJobs.length).toBeGreaterThan(0);
    for (const job of laneJobs) expect(['local', 'partlyLocal', 'ciOnly'], job.id).toContain(job.verdict.mark);
  });
});
