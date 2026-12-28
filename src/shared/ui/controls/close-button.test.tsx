import { readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CloseButton, OVERLAY_CLOSE_BOX, OVERLAY_CLOSE_ICON_SIZE } from './close-button';
import { ICON_SIZE } from '../tokens/icon-size';

/** Closes that are no overlay's: a tab in its strip, two panels and a place that stand in the page, and a search field. */
const NOT_AN_OVERLAY = [
  'src/views/docs-vault/ui/header/DocsVaultTabStrip.tsx',
  'src/views/project-detail/ui/now/CapabilityInspector.tsx',
  'src/views/project-detail/ui/now/FoldInspector.tsx',
  'src/views/work-status/ui/work/computer/PlaceName.tsx',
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

describe('CloseButton', () => {
  it('is an icon control in the overlay close box with the medium glyph', () => {
    render(<CloseButton label="Close" />);
    const button = screen.getByRole('button', { name: 'Close' });
    expect(button.getAttribute('data-control')).toBe('icon');
    expect(button.className).toContain(OVERLAY_CLOSE_BOX);
    expect(button.className).not.toMatch(/(?:^|\s)[hw]-[678](?:\s|$)/);
    expect(button.querySelector('svg')?.getAttribute('width')).toBe(String(ICON_SIZE.md));
    expect(OVERLAY_CLOSE_ICON_SIZE).toBe(ICON_SIZE.md);
  });

  it('is what every overlay closes with: no other file draws a cross that closes, or sizes its box', () => {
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
