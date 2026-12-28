import { ATLAS_GLYPHS, GLYPH_GRID, type AtlasGlyph, type AtlasIconName } from '@/shared/ui/atlas-icon/atlas-glyphs';
import { element } from '../element';
import { lineIcon, SVG } from '../line-icon';
import { addedLines, removedLines } from './example';
import styles from './window.module.css';

/** One of the app's own icons. */
export function atlasIcon(name: AtlasIconName): SVGSVGElement {
  const { strokes, points }: AtlasGlyph = ATLAS_GLYPHS[name];
  const svg = lineIcon(strokes.map(({ d }) => d), { grid: GLYPH_GRID, width: 1.5 });
  for (const { cx, cy, r } of points) {
    const dot = document.createElementNS(SVG, 'circle');
    dot.setAttribute('cx', String(cx));
    dot.setAttribute('cy', String(cy));
    dot.setAttribute('r', String(r));
    dot.setAttribute('fill', 'currentColor');
    dot.setAttribute('stroke', 'none');
    svg.append(dot);
  }
  return svg;
}

/** A file or a command, in letters of one width. */
export const code = (...content: string[]) => element('span', styles.code, ...content);

export const added = (count: number) => element('span', styles.added, addedLines(count));
export const removed = (count: number) => element('span', styles.removed, removedLines(count));
