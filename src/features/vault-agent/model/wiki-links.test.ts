import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { type OpenFence, wikiLinksOutsideCode } from './wiki-links';

type Case = {
  name: string;
  text: string;
  result: { paragraphs: { text: string; citations: string[] }[]; droppedCitations: string[] };
};
const table = JSON.parse(
  readFileSync(join(process.cwd(), 'src-tauri/crates/vault-agent/src/llm/agent_turn/goldens/typescript/citations.json'), 'utf8'),
) as { cases: Case[] };

/** What the runner decided about each mark; the panel must find the same marks to draw them. */
describe('the marks the panel draws are the marks the runner counted', () => {
  it.each(table.cases.map((entry) => [entry.name, entry] as const))('%s', (_name, { text, result }) => {
    const found = new Set<string>();
    let openFence: OpenFence | null = null;
    for (const paragraph of text.split(/\n{2,}/)) {
      const scanned = wikiLinksOutsideCode(paragraph, openFence);
      openFence = scanned.openFence;
      for (const link of scanned.links) {
        expect(paragraph.slice(link.start, link.end)).toBe(`[[${link.name}]]`);
        found.add(link.name.trim());
      }
    }
    const cited = result.paragraphs.flatMap((paragraph) => paragraph.citations);
    const names = (slug: string) => [slug, slug.slice(slug.lastIndexOf('/') + 1)];
    for (const name of found) {
      expect([...result.droppedCitations, ...cited.flatMap(names)]).toContain(name);
    }
    for (const dropped of result.droppedCitations) expect(found).toContain(dropped);
    for (const slug of cited) expect(names(slug).some((name) => found.has(name)), slug).toBe(true);
  });
});
