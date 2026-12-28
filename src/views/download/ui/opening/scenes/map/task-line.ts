import { between } from '../../../../lib/scene/easing';
import type { SceneText } from '../../../../lib/scene/scene';
import { element } from '../element';
import styles from './map.module.css';

/** The handed-over task, written letter by letter over the map. */
export function makeTaskLine(text: SceneText) {
  const letters = [...text('task')].map((letter) => element('span', undefined, letter));
  const written = element('span', undefined, ...letters);
  written.setAttribute('aria-hidden', 'true');
  const root = element('div', styles.task, element('small', undefined, text('given')), element('p', undefined, element('span', 'sr-only', text('task')), written));

  /** Where the line lies on its stage. Measuring costs a frame, so it is asked for only when the stage changed. */
  function measure(stage: HTMLElement) {
    const { left, top } = stage.getBoundingClientRect();
    const line = root.getBoundingClientRect();
    const ends = letters.map((letter) => letter.getBoundingClientRect().right - left);
    const first = letters[0]!.getBoundingClientRect();
    return {
      left: line.left - left,
      right: line.right - left,
      bottom: line.bottom - top,
      /** Where the caret stands after so many letters. */
      caretAfter: (count: number) => ({ x: (count ? ends[count - 1]! : first.left - left) + 5, y: first.top - top + first.height / 2 }),
    };
  }

  /** Shows the letters written by now and says how many they are. */
  function write(t: number): number {
    const typed = between(t, 0.3, 1) * letters.length;
    letters.forEach((letter, index) => {
      const opacity = typed > index ? '1' : '0';
      if (letter.style.opacity !== opacity) letter.style.opacity = opacity;
    });
    return Math.min(letters.length, Math.ceil(typed));
  }

  return { root, measure, write };
}
