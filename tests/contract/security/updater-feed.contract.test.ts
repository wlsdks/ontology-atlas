import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { pickPublishedRelease } from '../../../scripts/download/stage-hosted-updater-manifest.mjs';

const root = process.cwd();
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

describe('installed-app updater feed', () => {
  it('publishes one stable Pages manifest before upload and points Tauri at it', () => {
    const tauri = JSON.parse(read('src-tauri/tauri.conf.json'));
    const endpoints = tauri.plugins?.updater?.endpoints;
    expect(endpoints, 'updater endpoint census is empty').toHaveLength(1);
    expect(endpoints[0]).toBe(
      'https://ontologyatlas.com/update/latest.json',
    );

    const workflow = read('.github/workflows/deploy-pages.yml');
    const buildAt = workflow.indexOf('pnpm build');
    const stageAt = workflow.indexOf('pnpm desktop:stage-hosted-updater');
    const uploadAt = workflow.indexOf('actions/upload-pages-artifact@');
    expect(buildAt, 'Pages build step is missing').toBeGreaterThan(-1);
    expect(stageAt, 'updater manifest staging is missing').toBeGreaterThan(buildAt);
    expect(uploadAt, 'Pages artifact upload is missing').toBeGreaterThan(stageAt);

    const packageJson = JSON.parse(read('package.json'));
    expect(packageJson.scripts?.['desktop:stage-hosted-updater']).toContain(
      'out/update/latest.json',
    );
    expect(read('scripts/download/check-hosted-download-surface.mjs')).toContain(
      '/update/latest.json',
    );
  });

  it('stages that feed from one workflow, which skips every beta release', () => {
    const workflows = readdirSync(path.join(root, '.github/workflows')).filter((name) => name.endsWith('.yml'));
    expect(workflows.length, 'workflow census is empty').toBeGreaterThan(3);
    const stagers = workflows.filter((name) =>
      read(`.github/workflows/${name}`).includes('desktop:stage-hosted-updater'),
    );
    expect(stagers).toEqual(['deploy-pages.yml']);

    const newest = pickPublishedRelease([
      { tag_name: 'v9.0.0', draft: false, prerelease: true, published_at: '2026-09-03T00:00:00Z' },
      { tag_name: 'v9.0.1-beta.1', draft: false, prerelease: false, published_at: '2026-09-02T00:00:00Z' },
      { tag_name: 'v8.9.0', draft: false, prerelease: false, published_at: '2026-09-01T00:00:00Z' },
    ]);
    expect(newest.tag_name, 'a pre-release or beta tag reached the stable feed').toBe('v8.9.0');
  });
});
