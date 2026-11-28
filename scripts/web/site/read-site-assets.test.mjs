import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { readSiteAssets } from './read-site-assets.mjs';

/** A site folder holding only the client build's manifest. */
function siteWith(routeChunks) {
  const folder = mkdtempSync(join(tmpdir(), 'site-assets-'));
  mkdirSync(join(folder, '.vite'));
  const manifest = {
    'index.html': { file: 'assets/index.js', isEntry: true, css: ['assets/index.css'] },
    'src/app/old-folder-cleanup.ts': { file: 'assets/cleanup.js', isEntry: true },
    ...routeChunks,
  };
  writeFileSync(join(folder, '.vite', 'manifest.json'), JSON.stringify(manifest));
  return folder;
}

test("a page links its route's split chunk and stylesheet, whatever the plugin names its query", () => {
  for (const query of ['?tsr-split=component', '?split=page']) {
    const folder = siteWith({ [`src/app/routes/$locale/_site/download.tsx${query}`]: { file: 'assets/download.js', css: ['assets/download.css'] } });
    try {
      const assets = readSiteAssets(folder).forRoutes(['__root__', '/$locale', '/$locale/_site/download']);
      assert.deepEqual(assets.stylesheets, ['/assets/index.css', '/assets/download.css']);
      assert.ok(assets.preloadedModules.includes('/assets/download.js'));
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }
});

test('a build whose route files have no split chunk fails instead of writing pages without their stylesheets', () => {
  const folder = siteWith({ 'src/app/routes/$locale/_site/download.tsx': { file: 'assets/download.js', css: ['assets/download.css'] } });
  try {
    assert.throws(() => readSiteAssets(folder), /no route file under src\/app\/routes has a split chunk/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
