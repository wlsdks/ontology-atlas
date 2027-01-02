import { readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';

import { describe, expect, it } from 'vitest';

/** Closes that are no overlay's: two tabs in their strips, two panels that stand in the page, and a search field. */
const NOT_AN_OVERLAY = [
  'src/views/docs-vault/ui/header/DocsVaultTabStrip.tsx',
  'src/views/project-detail/ui/now/CapabilityInspector.tsx',
  'src/views/project-detail/ui/now/FoldInspector.tsx',
  'src/views/work-status/ui/work/while-closed/WhileClosedTab.tsx',
  'src/widgets/git-repository/ui/history/CommitSearch.tsx',
];

const read = (relative: string) => readFileSync(join(process.cwd(), relative), 'utf8');

/** A cross drawn as the first thing inside an element whose label says close. */
function drawsItsOwnClose(source: string): boolean {
  return source.split(/<X\b/).slice(0, -1).some((before) => {
    const holder = before.slice([...before.matchAll(/<[A-Za-z]/g)].at(-1)?.index);
    return /\b(?:aria-)?label=[^\n]*close/i.test(holder);
  });
}

describe('closing an overlay', () => {
  it('takes CloseButton: no other file draws a cross that closes, or sizes its box', () => {
    const files = readdirSync(join(process.cwd(), 'src'), { recursive: true })
      .map((file) => `src/${String(file).split(sep).join('/')}`)
      .filter((file) => file.endsWith('.tsx') && !file.endsWith('.test.tsx') && file !== 'src/shared/ui/controls/close-button.tsx');
    const sources = files.map((file) => [file, read(file)] as const);

    expect(sources.filter(([, source]) => source.includes('<CloseButton')).length).toBeGreaterThan(20);
    expect(sources.filter(([, source]) => drawsItsOwnClose(source)).map(([file]) => file).sort()).toEqual(NOT_AN_OVERLAY);
    expect(sources.filter(([, source]) => source.includes('--overlay-close-size')).map(([file]) => file)).toEqual([]);

    const toast = read('src/shared/ui/toast/toast.tsx');
    expect(toast).toContain('OVERLAY_CLOSE_BOX');
    expect(toast).toContain('OVERLAY_CLOSE_ICON_SIZE');
  });
});
