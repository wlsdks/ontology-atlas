import { between, easeOut } from '../../../lib/scene/easing';
import { element, show } from '../../opening/scenes/element';
import { lineIcon } from '../../opening/scenes/line-icon';
import styles from './menu-bar.module.css';
import { quiet, smallButton, tile } from './tile-stage';

/** The figure turns its head and looks up over these pictures of its sheet, then stays so. */
const LOOKS_UP = 6;

/** The window is closed; a task asks, the mark in the menu bar takes its dot, and its panel opens. */
export const menubar = tile(
  'menubar',
  (text) => {
    const calm = element('i', `${styles.mark} ${styles.calm}`);
    const needsYou = element('i', `${styles.mark} ${styles.needsYou}`);
    const held = element('i', styles.held);
    const network = lineIcon(['M2.5 6.5a8 8 0 0 1 11 0M4.7 8.9a4.8 4.8 0 0 1 6.6 0M7 11.2a1.6 1.6 0 0 1 2 0'], { grid: 16, width: 1.5 });
    const battery = lineIcon(['M4.4 4h12.2a2.4 2.4 0 0 1 2.4 2.4v3.2a2.4 2.4 0 0 1-2.4 2.4H4.4A2.4 2.4 0 0 1 2 9.6V6.4A2.4 2.4 0 0 1 4.4 4zM5.5 8h7M21 7v2'], { grid: 24, width: 1.3 });
    battery.setAttribute('viewBox', '0 0 24 16');
    const bar = element('div', styles.bar, element('span', styles.item, held, calm, needsYou), network, battery, element('span', undefined, text('clock')));

    const sheet = element('i', styles.sheet);
    const asks = element(
      'div',
      styles.asks,
      element('i', styles.figure, sheet),
      element('p', undefined, element('b', undefined, 'shop'), element('span', undefined, text('task')), quiet(text('waits'))),
      smallButton(text('open'), styles.open),
    );
    const drop = element('div', styles.drop, asks, element('p', styles.others, element('span', undefined, text('working')), quiet('shop')));
    return {
      lasts: 2.3,
      content: [bar, drop],
      draw(t) {
        const asked = between(t, 0.1, 0.25);
        calm.style.opacity = String(1 - asked);
        needsYou.style.opacity = String(asked);
        needsYou.style.transform = `scale(${(1 + 0.16 * Math.sin(Math.PI * between(t, 0.1, 0.45))).toFixed(3)})`;
        held.style.opacity = between(t, 0.3, 0.42).toFixed(3);
        const opened = easeOut(between(t, 0.4, 0.75));
        show(drop, opened, -10 * (1 - opened));
        sheet.style.transform = `translateX(${(-100 * Math.min(LOOKS_UP - 1, Math.floor(LOOKS_UP * between(t, 0.65, 1.45)))) / 24}%)`;
      },
    };
  },
  styles.desk,
);
