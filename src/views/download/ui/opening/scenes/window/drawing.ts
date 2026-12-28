import { ATLAS_GLYPHS, GLYPH_GRID, type AtlasGlyph, type AtlasIconName } from '@/shared/ui/atlas-icon/atlas-glyphs';
import { element } from '../element';
import { addedLines, removedLines } from './example';
import styles from './window.module.css';

const SVG = 'http://www.w3.org/2000/svg';

interface Pen {
  grid: number;
  width: number;
}

/** A line drawing from path data, in the colour of the text around it. */
export function lineIcon(paths: readonly string[], { grid, width }: Pen, className?: string): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  if (className) svg.setAttribute('class', className);
  svg.setAttribute('viewBox', `0 0 ${grid} ${grid}`);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', String(width));
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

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

/** Changes the words of an element only when they differ, so a frame lays out no text it already has. */
export function say(target: HTMLElement, words: string): void {
  if (target.textContent !== words) target.textContent = words;
}

export function show(target: HTMLElement, opacity: number, down = 0): void {
  target.style.opacity = opacity.toFixed(3);
  target.style.transform = down ? `translateY(${down.toFixed(1)}px)` : 'none';
}
