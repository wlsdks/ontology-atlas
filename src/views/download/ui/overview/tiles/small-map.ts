import { SVG } from '../../opening/scenes/line-icon';
import styles from './small-map.module.css';

/** A project's map as small as a picture of it gets: its middle, its domains, and the pieces around them. */

export interface SmallDomain {
  /** From the middle. */
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly pieces: number;
}

const SIZE = 126;
const MIDDLE = SIZE / 2;
/** The pieces stand in a fan on the far side of their domain, this many degrees apart. */
const FAN = 24;
const PIECE_AWAY = 6;

/** Where the pieces of a domain stand, from the map's middle. */
export function piecesOf({ x, y, radius, pieces }: SmallDomain): readonly { x: number; y: number }[] {
  const outward = Math.atan2(y, x);
  return Array.from({ length: pieces }, (_, at) => {
    const angle = outward + ((at - (pieces - 1) / 2) * FAN * Math.PI) / 180;
    return { x: x + (radius + PIECE_AWAY) * Math.cos(angle), y: y + (radius + PIECE_AWAY) * Math.sin(angle) };
  });
}

function shape(tag: 'circle' | 'path', className: string | undefined, attributes: Record<string, string | number>): SVGElement {
  const made = document.createElementNS(SVG, tag);
  if (className) made.setAttribute('class', className);
  for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, String(value));
  return made;
}

const disc = (x: number, y: number, radius: number, className?: string) => [
  shape('circle', `${styles.ring} ${className ?? ''}`, { cx: x, cy: y, r: radius }),
  shape('circle', `${styles.core} ${className ?? ''}`, { cx: x, cy: y, r: radius * 0.55 }),
];

export function smallMap(domains: readonly SmallDomain[]): SVGSVGElement {
  const map = document.createElementNS(SVG, 'svg');
  map.setAttribute('viewBox', `0 0 ${SIZE} ${SIZE}`);
  map.setAttribute('aria-hidden', 'true');
  for (const domain of domains) {
    const x = MIDDLE + domain.x;
    const y = MIDDLE + domain.y;
    map.append(
      shape('path', styles.twig, { d: `M${MIDDLE} ${MIDDLE}L${x} ${y}` }),
      ...piecesOf(domain).map((piece) => shape('circle', styles.piece, { cx: MIDDLE + piece.x, cy: MIDDLE + piece.y, r: 1.7 })),
      ...disc(x, y, domain.radius),
    );
  }
  map.append(...disc(MIDDLE, MIDDLE, 7.5, styles.middle));
  return map;
}

/** Marks the middle of a map: something in it waits for a person. */
export function waitingMark(map: SVGSVGElement): { halo: SVGElement; core: SVGElement } {
  const halo = shape('circle', styles.halo, { cx: MIDDLE, cy: MIDDLE, r: 11.5 });
  const core = shape('circle', styles.waiting, { cx: MIDDLE, cy: MIDDLE, r: 4 });
  map.append(halo, core);
  return { halo, core };
}
