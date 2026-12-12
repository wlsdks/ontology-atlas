import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { SITE_MESSAGE_PATHS } from '@/app-providers/routes/-site/build-facts';
import { minimalCover, pageEntries, translationReads } from '@/tests/helpers/translation-reads';

import { pickMessagePaths } from '@/i18n/gateway-messages';

/**
 * The public layout hands its tree only `SITE_MESSAGE_PATHS` (the gateway's paths plus the two the
 * head and the skip link read), so a module that reads another namespace would render a missing
 * message on a public page. This walks the import graph from the public layout and pages
 * (`translationReads`).
 */

const ROOT = process.cwd();
const GATEWAY_DIR = path.join(ROOT, 'src', 'app', 'routes', '$locale', '_site');

describe('gateway message paths', () => {
  const entries = pageEntries(GATEWAY_DIR);
  const { namespaces, unreadable, modules } = translationReads(entries);

  it('probe: the walk starts at the public layout and reaches the pages’ tree', () => {
    expect(entries.map((file) => path.relative(GATEWAY_DIR, file))).toContain('route.tsx');
    expect(entries.length).toBeGreaterThanOrEqual(5);
    expect(modules, 'modules reached').toBeGreaterThan(100);
    expect(namespaces.size, 'namespaces read').toBeGreaterThan(10);
  });

  it('every namespace the tree reads can be read statically', () => {
    expect([...unreadable].sort()).toEqual([]);
  });

  it('the layout hands over exactly the namespaces its tree reads', () => {
    expect(
      minimalCover(SITE_MESSAGE_PATHS),
      'Edit GATEWAY_MESSAGE_PATHS in src/i18n/gateway-messages.ts (or the two extra paths in build-facts.ts) to this list.',
    ).toEqual(minimalCover(namespaces));
  });

  it('every listed path exists in each locale', () => {
    for (const locale of ['en', 'ko', 'ja', 'zh']) {
      const catalog = JSON.parse(readFileSync(path.join(ROOT, 'messages', `${locale}.json`), 'utf8'));
      const picked = pickMessagePaths(catalog, SITE_MESSAGE_PATHS);
      for (const dotted of SITE_MESSAGE_PATHS) {
        const value = dotted.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], picked);
        expect(value, `${locale}: ${dotted}`).toBeDefined();
      }
    }
  });
});

describe('pickMessagePaths', () => {
  it('copies the named subtrees and nothing beside them', () => {
    const messages = { a: { b: { c: 1 }, d: 2 }, e: 3, f: { g: 4 } };
    expect(pickMessagePaths(messages, ['a.b', 'f'])).toEqual({ a: { b: { c: 1 } }, f: { g: 4 } });
  });

  it('keeps an ancestor whole and leaves the source untouched', () => {
    const messages = { a: { b: 1, c: 2 } };
    expect(pickMessagePaths(messages, ['a.b', 'a'])).toEqual({ a: { b: 1, c: 2 } });
    expect(messages).toEqual({ a: { b: 1, c: 2 } });
  });

  it('skips a path the catalog lacks', () => {
    expect(pickMessagePaths({ a: 1 }, ['missing.key', 'a'])).toEqual({ a: 1 });
  });
});
