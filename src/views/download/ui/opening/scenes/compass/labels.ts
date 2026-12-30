import { between, clamp, easeOut } from '../../../../lib/scene/easing';
import type { SceneText } from '../../../../lib/scene/scene';
import { element } from '../element';
import { RADIAN } from '../light';
import styles from './compass.module.css';
import { DIAGONAL } from './dial';

export interface CompassPlace {
  x: number;
  y: number;
  radius: number;
  /** The width of the stage. */
  width: number;
}

/** The files of the invented example, each at its place on the ring. */
const FILES = [
  { angle: 112, name: 'total.mjs', added: '+2', removed: '−1' },
  { angle: 304, name: 'total.test.mjs', added: '+4' },
] as const;

/** The names round the compass. The picture as a whole has one description, so each label is hidden from a reader. */
export function compassLabels(text: SceneText) {
  const label = (className: string | undefined, ...children: (Node | string)[]) => {
    const made = element('div', `${styles.label} ${className}`, ...children);
    made.setAttribute('aria-hidden', 'true');
    return made;
  };
  const files = FILES.map((file) => {
    const counts = [element('i', styles.added, file.added)];
    if ('removed' in file) counts.push(element('i', styles.removed, file.removed));
    return { angle: file.angle, label: label(styles.file, file.name, ...counts) };
  });
  const leftOut = label(
    styles.leftOut,
    element('b', undefined, text('left')),
    element('strong', undefined, text('leftWhat')),
    text('leftWhy1'),
    element('br', undefined),
    text('leftWhy2'),
  );
  const unsure = label(styles.unsure, element('b', undefined, text('unsure')), text('unsureWhat'));
  const box = element('div', undefined, ...files.map((file) => file.label), leftOut, unsure);
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', text('alt'));

  /** Clear of the ring; on a narrow stage the words need the room more. */
  const fromBreak = ({ radius, width }: CompassPlace) => radius * 0.2 + (width < 1100 ? 0 : 16);

  return {
    box,
    lay(place: CompassPlace) {
      const { x, radius, width } = place;
      leftOut.style.maxWidth = `${Math.max(120, width - x - radius * DIAGONAL - fromBreak(place) - 14)}px`;
    },
    /** Each file's name comes out as the needle passes it, with a line from the ring to it. */
    nameFiles(paint: CanvasRenderingContext2D, { x, y, radius, width }: CompassPlace, passed: number) {
      paint.strokeStyle = '#b7b1a2';
      paint.lineWidth = 1;
      for (const file of files) {
        const shown = easeOut(between(passed, file.angle - 4, file.angle + 34));
        const [right, down] = [Math.sin(file.angle * RADIAN), -Math.cos(file.angle * RADIAN)];
        const from = radius * 1.09 + 4 + 6 * (1 - shown);
        const wide = file.label.offsetWidth;
        const left = clamp(x + right * from + (right < 0 ? -wide - 14 : 14), 8, width - wide - 8);
        moveTo(file.label, left, y + down * from - 10, shown);
        paint.globalAlpha = 0.6 * shown;
        paint.beginPath();
        paint.moveTo(x + right * radius * 1.035, y + down * radius * 1.035);
        paint.lineTo(x + right * radius * 1.09 + (right < 0 ? -4 : 4), y + down * radius * 1.09);
        paint.stroke();
      }
    },
    /** What was left out stands by the break, and what was not checked by the one opposite it. */
    nameBreaks(place: CompassPlace, leftOutShown: number, unsureShown: number) {
      const { x, y, radius } = place;
      const aside = radius * DIAGONAL;
      const lifted = 46 + Math.max(0, leftOut.offsetHeight - 102);
      moveTo(leftOut, x + aside + fromBreak(place), y - aside - lifted + 8 * (1 - leftOutShown), leftOutShown);
      moveTo(unsure, x - aside - radius * 0.16 - unsure.offsetWidth, y + aside - 20, unsureShown);
    },
  };
}

function moveTo(label: HTMLElement, x: number, y: number, shown: number) {
  label.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  label.style.opacity = String(shown);
}
