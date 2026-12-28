export const SVG = 'http://www.w3.org/2000/svg';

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
