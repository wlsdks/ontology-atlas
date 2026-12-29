import path from 'node:path';

import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter, tanstackRouterGenerator } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

import packageJson from './package.json' with { type: 'json' };
import { APP_FOLDER as DEFAULT_APP_FOLDER, SITE_FOLDER as DEFAULT_SITE_FOLDER } from './scripts/lib/web/built-folders.mjs';
import { atlasAppFolder } from './scripts/vite/atlas-app-folder.ts';
import { atlasIndexHtml } from './scripts/vite/atlas-index-html.ts';
import { atlasMarkdownBody } from './scripts/vite/atlas-markdown-body.ts';
import { preloadWithoutFilesLoadedAtStart } from './scripts/vite/files-loaded-at-start.ts';
import { FROZEN_INTRINSICS_PACKAGES, frozenIntrinsicsCompat } from './scripts/vite/frozen-intrinsics-compat.ts';

const root = import.meta.dirname;

/** Where the installed app's files are written; `ATLAS_APP_FOLDER` names another folder for the perf build only. */
const APP_FOLDER = process.env.ATLAS_APP_FOLDER ?? DEFAULT_APP_FOLDER;

/** Where the website's files are written: the same bundle with everything in `public/`, then the prerendered pages. */
const SITE_FOLDER = DEFAULT_SITE_FOLDER;

const ROUTES = { target: 'react', routesDirectory: './src/app/routes', quoteStyle: 'single', semicolons: true } as const;

/**
 * The route modules only the website serves. The installed app offers no download of itself, so its route
 * tree (`src/app/app-route-tree.gen.ts`) is generated without them and its folder holds
 * none of their code. `/<language>/download/` there is an address no screen owns.
 */
const WEBSITE_ONLY_ROUTES = '^(download|overview)\\.tsx$';

const MESSAGE_FILE = /\/messages\/([a-z]{2})\/([A-Za-z]+)\.json$/;

/** One chunk for the icons several screens draw. Alone, each is a file of 200 bytes that every screen's list of files has to name. */
const SHARED_ICONS = { name: 'icons', test: /node_modules\/.*lucide-react/, minShareCount: 3 };

/** A chunk of one message namespace is named by its locale and namespace, so `download.json` is not mistaken for the download page. */
function chunkFileName({ facadeModuleId, moduleIds }: { facadeModuleId: string | null; moduleIds: readonly string[] }): string {
  const only = facadeModuleId ?? (moduleIds.length === 1 ? moduleIds[0]! : null);
  const message = only ? MESSAGE_FILE.exec(only) : null;
  return message ? `assets/messages-${message[1]}-${message[2]}-[hash].js` : 'assets/[name]-[hash].js';
}

const preload = preloadWithoutFilesLoadedAtStart();

export default defineConfig(({ command, mode }) => ({
  root,
  // Vitest reads this file in mode `test`: it needs the transform, and neither the route generators, the stylesheet nor an output folder.
  plugins:
    mode === 'test'
      ? [react(), atlasMarkdownBody()]
      : [
          frozenIntrinsicsCompat(),
          tanstackRouter({ ...ROUTES, generatedRouteTree: './src/app/route-tree.gen.ts', autoCodeSplitting: true }),
          tanstackRouterGenerator({ ...ROUTES, generatedRouteTree: './src/app/app-route-tree.gen.ts', routeFileIgnorePattern: WEBSITE_ONLY_ROUTES }),
          react(),
          tailwindcss(),
          atlasMarkdownBody(),
          atlasIndexHtml(root),
          ...(mode === 'site' ? [] : [atlasAppFolder(), preload.plugin]),
        ],
  resolve: {
    // The path aliases are the ones `tsconfig.base.json` declares, written once.
    tsconfigPaths: true,
    // The installed app's build reads the route tree without the website's pages; every other run reads them all.
    alias: command === 'build' && mode !== 'site' ? [{ find: /^\.\.\/route-tree\.gen$/, replacement: path.join(root, 'src/app/app-route-tree.gen') }] : [],
  },
  // `ATLAS_PUBLIC_*` variables of the build's environment reach `import.meta.env`; `src/app/vite-env.d.ts` types them.
  envPrefix: 'ATLAS_PUBLIC_',
  optimizeDeps: { exclude: [...FROZEN_INTRINSICS_PACKAGES] },
  define: {
    'import.meta.env.ATLAS_PUBLIC_RELEASE_VERSION': JSON.stringify(packageJson.version),
  },
  build: {
    outDir: mode === 'site' ? SITE_FOLDER : APP_FOLDER,
    emptyOutDir: true,
    // The prerender links the entry's files, which the manifest names.
    manifest: mode === 'site',
    ...(mode === 'site' ? {} : { modulePreload: { resolveDependencies: preload.resolveDependencies } }),
    rolldownOptions: {
      // An app address in a browser runs no screen, only the small script that forgets an earlier website's folders.
      ...(mode === 'site'
        ? { input: { index: path.join(root, 'index.html'), 'old-folder-cleanup': path.join(root, 'src/app/old-folder-cleanup.ts') } }
        : {}),
      output: { chunkFileNames: chunkFileName, codeSplitting: { groups: [SHARED_ICONS] } },
    },
    // Every asset is a file the WebView's `'self'` policy covers; none becomes an inline `data:` address.
    assetsInlineLimit: 0,
    target: 'es2022',
  },
  server: {
    host: '127.0.0.1',
    strictPort: true,
    // The server a browser test starts (`playwright.config.ts`) watches no file: a save during the run would swap
    // modules under the open page, and one that reaches the folder's provider drops a folder that is still opening.
    ...(process.env.ATLAS_DEV_SERVER_WATCH === 'off' ? { watch: null } : {}),
  },
  preview: {
    host: '127.0.0.1',
    strictPort: true,
  },
}));
