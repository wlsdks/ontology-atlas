import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * `data-ui-audit-unequal` turns the ui-audit regularity check off for a parent's children, so it
 * may only sit where unequal heights are the data: the Overview's composition map, whose groups are
 * as tall as their element counts. A new use is a design decision, added here with its reason.
 */
const root = join(import.meta.dirname, '..', '..', '..');
const ATTRIBUTE = 'data-ui-audit-unequal';
const ALLOWED: Record<string, string> = {
  'src/views/project-detail/ui/composition/CompositionMap.tsx': "a group's height is its element count",
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !entry.name.includes('.test.') ? [path] : [];
  });
}

describe('ui-audit unequal-height exemption', () => {
  it('is set only by the composition map, with the reason the audit prints', () => {
    const users = sourceFiles(join(root, 'src'))
      .filter((file) => readFileSync(file, 'utf8').includes(ATTRIBUTE))
      .map((file) => relative(root, file).split('\\').join('/'));
    expect(users).toEqual(Object.keys(ALLOWED));
    for (const [file, reason] of Object.entries(ALLOWED)) {
      const text = readFileSync(join(root, file), 'utf8');
      expect(text, `${file} names its reason`).toContain(`"${reason}"`);
      expect(text, `${file} sets the attribute on the map and on each block`).toMatch(new RegExp(`${ATTRIBUTE}=\\{UNEQUAL_BY_DESIGN\\}[\\s\\S]*${ATTRIBUTE}=\\{UNEQUAL_BY_DESIGN\\}`));
    }
  });
});
