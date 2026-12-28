import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

import { buildBootScript } from '../../src/i18n/boot-script.ts';
import { LOCALE_META, LOCALE_STORAGE_KEY } from '../../src/i18n/locales.ts';
import { routing } from '../../src/i18n/routing.ts';
import { webContentSecurityPolicy } from '../../src/shared/config/site/web-content-security-policy.ts';
import { inlineScriptHash } from './inline-script-hash.ts';

const BOOT_SCRIPT_MARK = '<!--atlas:boot-script-->';
const BOOT_FRAME_MARK = '<!--atlas:boot-frame-->';

type LocaleCode = keyof typeof LOCALE_META;

/**
 * What the installed app paints before its script runs: the frame's ground and nothing on it,
 * which every screen stands on and a resize uncovers, so the launch lifts with the window's edge as it was.
 * Before the restore no one knows whether the door or a folder comes, so any word would be one about
 * to be wrong; the shell's launch cover takes over from it (`src/app/providers/ColdStartCover.tsx`).
 * Busy like the route stand-ins, so focus a person puts on its `#main` moves to the screen's.
 */
export const BOOT_FRAME = [
  '<div id="boot" aria-busy="true" class="fixed inset-0 z-[var(--z-dialog)] bg-[color:var(--frame-canvas)]">',
  '<main id="main" tabindex="-1" data-route-loading="true" class="h-full"></main>',
  '</div>',
].join('');

export function listLocaleCodes(root: string): string[] {
  const declared = new Set<string>(routing.locales);
  const codes = fs
    .readdirSync(path.join(root, 'messages'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && declared.has(entry.name))
    .map((entry) => entry.name);
  if (codes.length === 0) throw new Error('no language folder under messages/');
  return codes;
}

/** The one inline script of a document: the window's language, the installed app, the text size and the rail with names, before first paint. */
export function bootScriptFor(codes: readonly string[]): string {
  return buildBootScript({
    htmlLang: Object.fromEntries(codes.map((code) => [code, LOCALE_META[code as LocaleCode].htmlLang])),
    defaultLocale: routing.defaultLocale,
    storageKey: LOCALE_STORAGE_KEY,
  });
}

/**
 * Fills the two marks of `index.html`: the boot script and the boot frame. The built document states its
 * own policy, as the website's export does, allowing its one inline script by hash.
 */
export function atlasIndexHtml(root: string): Plugin {
  const codes = listLocaleCodes(root);
  return {
    name: 'atlas-index-html',
    transformIndexHtml: {
      order: 'pre',
      handler(html, context) {
        const script = bootScriptFor(codes);
        const page = html.replace(BOOT_SCRIPT_MARK, `<script>${script}</script>`).replace(BOOT_FRAME_MARK, BOOT_FRAME);
        // The dev server's hot-reload client would break under the policy.
        if (context.server) return page;
        return {
          html: page,
          tags: [
            {
              tag: 'meta',
              attrs: { 'http-equiv': 'Content-Security-Policy', content: webContentSecurityPolicy([inlineScriptHash(script)]) },
              injectTo: 'head-prepend' as const,
            },
          ],
        };
      },
    },
  };
}
