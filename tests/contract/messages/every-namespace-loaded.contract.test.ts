import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { SITE_MESSAGE_PATHS } from '@/app-providers/routes/-site/build-facts';
import { messageNamespacesOf } from '@/i18n/gateway-messages';
import { NOT_FOUND_MESSAGES } from '@/i18n/not-found-messages';
import { ROUTE_ERROR_MESSAGES } from '@/i18n/route-error-messages';
import { FEATURE_NAMESPACES } from '@/i18n/workbench-catalog';
import { LAYOUT_NAMESPACES, SCREEN_NAMESPACES, TALK_NAMESPACES } from '@/i18n/workbench-namespaces';

/**
 * A namespace file reaches a screen only through a list a surface loads: the workbench's layout and screens,
 * the features' own folders, the public pages' paths, or the 404's and the error boundary's imports. A file no list names is copy nothing
 * can show, so it fails here. The prerender's `loadWorkbenchCatalog` loads every file and names none, so it
 * does not count.
 */
const LOADED = new Set<string>([
  ...LAYOUT_NAMESPACES,
  ...TALK_NAMESPACES,
  ...FEATURE_NAMESPACES,
  ...Object.values(SCREEN_NAMESPACES).flat(),
  ...messageNamespacesOf(SITE_MESSAGE_PATHS),
  ...Object.keys(NOT_FOUND_MESSAGES.en),
  ...Object.keys(ROUTE_ERROR_MESSAGES.en),
]);

const NAMESPACE_FILES = Object.keys(JSON.parse(readFileSync(path.join(process.cwd(), 'messages', 'en.json'), 'utf8')) as object);

describe('every message namespace is loaded by some surface', () => {
  it('probe: the lists and the folder are read', () => {
    expect(LOADED.size).toBeGreaterThan(50);
    expect(NAMESPACE_FILES.length).toBeGreaterThan(50);
  });

  it('no namespace is missing from every loading list', () => {
    const unloaded = NAMESPACE_FILES.filter((namespace) => !LOADED.has(namespace));
    expect(
      unloaded,
      'Add the namespace to the list of the surface that reads it (src/i18n/workbench-namespaces.ts, GATEWAY_MESSAGE_PATHS, or a standalone list), or delete its four files if nothing reads it.',
    ).toEqual([]);
  });
});
