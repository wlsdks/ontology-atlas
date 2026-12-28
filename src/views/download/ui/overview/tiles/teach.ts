import { between, easeInOut, easeOut, mix, pressed } from '../../../lib/scene/easing';
import { element, say, show } from '../../opening/scenes/element';
import { aroundBlank } from '../scenes/blank';
import shared from '../scenes/shared/shared.module.css';
import { panel, quiet, smallButton, swap, swapAt, tile } from './tile-stage';
import styles from './teach.module.css';

/** An answer the AI wrote has a hole nobody had a rule for. The person answers once, and the answer is written again. */
export const teach = tile('teach', (text) => {
  const [before, after] = aroundBlank(text, 'letter', 'gap');
  const letter = (filled: HTMLElement) => element('span', styles.letter, before, filled, after);
  const open = letter(element('span', styles.gap, text('gap')));
  const rewritten = letter(element('b', styles.fill, text('answer')));
  const typed = element('span', undefined);
  const caret = element('i', shared.caret);
  const keep = smallButton(text('keep'));
  const ask = element('div', styles.ask, element('p', styles.field, typed, caret), keep);
  const kept = element('p', styles.kept, quiet(text('rule')), element('b', undefined, text('answer')));
  return {
    lasts: 2.6,
    content: [panel(element('p', undefined, quiet(text('by'))), swap(open, rewritten, styles.letters), element('div', styles.question, element('b', undefined, text('question')), ask, kept))],
    draw(t) {
      const answer = text('answer');
      say(typed, answer.slice(0, Math.round(answer.length * between(t, 0.4, 0.75))));
      caret.style.opacity = t < 1.1 ? '1' : '0';
      keep.style.opacity = mix(0.55, 1, between(t, 0.7, 0.85)).toFixed(3);
      keep.style.transform = `scale(${pressed(between(t, 1, 1.25)).toFixed(4)})`;
      show(ask, 1 - easeInOut(between(t, 1.25, 1.5)));
      const told = easeOut(between(t, 1.45, 1.8));
      show(kept, told, 5 * (1 - told));
      swapAt(t, 1.8, open, rewritten);
    },
  };
});
