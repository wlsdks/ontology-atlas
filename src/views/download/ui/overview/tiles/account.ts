import { between, easeInOut } from '../../../lib/scene/easing';
import type { SceneText } from '../../../lib/scene/scene';
import { element } from '../../opening/scenes/element';
import styles from './account.module.css';
import { aroundBlank } from '../scenes/blank';
import { panel, quiet, swap, swapAt, tile } from './tile-stage';

const ROW_HEIGHT = 58;

const accountRow = (name: string, address: string, percent: number) => {
  const used = element('i', undefined);
  used.style.width = `${percent}%`;
  return element('div', styles.row, element('p', undefined, name, quiet(address)), element('span', styles.use, used), element('span', undefined, `${percent}%`), element('i', styles.choice));
};

/** The account new tasks open with, once for each choice: only what differs between the two is swapped. */
function opensWith(text: SceneText, account: string): { before: string; rest: HTMLElement } {
  const [before, after] = aroundBlank(text, 'opens', 'account');
  return { before, rest: element('span', undefined, element('b', undefined, account), after) };
}

/** One account is nearly used up, so the next task is given to the other. */
export const account = tile('account', (text) => {
  const chosen = element('i', styles.chosen);
  const work = opensWith(text, text('work'));
  const own = opensWith(text, text('own'));
  return {
    lasts: 2.1,
    content: [
      panel(
        element('p', styles.columns, quiet(text('account')), quiet(text('use')), quiet(text('next'))),
        element('div', styles.rows, accountRow(text('work'), 'jin@shop.example', 82), accountRow(text('own'), 'jin@mail.example', 14), chosen),
        element('p', styles.opens, work.before, swap(work.rest, own.rest)),
      ),
    ],
    draw(t) {
      const moved = easeInOut(between(t, 0.6, 1));
      chosen.style.transform = `translateY(${(ROW_HEIGHT * moved).toFixed(2)}px) scale(${(1 - 0.25 * Math.sin(Math.PI * moved)).toFixed(3)})`;
      swapAt(t, 1.05, work.rest, own.rest);
    },
  };
});
