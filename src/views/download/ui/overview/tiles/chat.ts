import { between, easeInOut, mix, pressed } from '../../../lib/scene/easing';
import { element, show } from '../../opening/scenes/element';
import { code } from '../scenes/shared/pieces';
import styles from './chat.module.css';
import { heading, panel, quiet, smallButton, strike, swap, tile } from './tile-stage';

const LINE_HEIGHT = 27;

/** What a chat changed in a file is taken back: the line it wrote goes and the one it removed returns. */
export const chat = tile('chat', (text) => {
  const undo = smallButton(text('undo'));
  const undone = quiet(text('undone'));
  const fileGone = strike();
  const wash = element('i', styles.wash);
  const lineGone = strike();
  const returns = element('p', styles.gone, wash, element('span', undefined, text('gone'), lineGone));
  const goes = element('p', styles.added, text('back'));
  const below = [text('far'), text('again')].map((line) => element('p', undefined, line));
  return {
    lasts: 2.4,
    content: [
      panel(
        heading(text('heading'), swap(undo, undone, styles.state)),
        element('p', styles.file, quiet(text('changed')), element('span', undefined, code('shipping-fee.md'), fileGone)),
        element('div', styles.lines, element('p', undefined, '## Includes'), returns, goes, ...below),
      ),
    ],
    draw(t) {
      const back = easeInOut(between(t, 0.95, 1.45));
      show(undo, 1 - between(t, 0.9, 1.05));
      undo.style.transform = `scale(${pressed(between(t, 0.6, 0.85)).toFixed(4)})`;
      show(undone, between(t, 1.35, 1.55));
      show(goes, 1 - back);
      returns.style.opacity = mix(0.6, 1, back).toFixed(3);
      wash.style.opacity = (1 - back).toFixed(3);
      lineGone.style.transform = `scaleX(${(1 - back).toFixed(4)})`;
      for (const line of below) line.style.transform = `translateY(${(-LINE_HEIGHT * back).toFixed(2)}px)`;
      fileGone.style.transform = `scaleX(${between(t, 1.3, 1.6).toFixed(4)})`;
    },
  };
});
