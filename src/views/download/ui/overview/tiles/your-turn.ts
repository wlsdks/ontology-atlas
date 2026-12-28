import { between, easeInOut, pressed, smooth } from '../../../lib/scene/easing';
import { element, say, show } from '../../opening/scenes/element';
import { heading, panel, quiet, smallButton, tick, tile } from './tile-stage';
import styles from './your-turn.module.css';

const ROW_HEIGHT = 64;

/** Three things wait for a person; one is answered and leaves, and the rest move up. */
export const turn = tile('turn', (text) => {
  const count = element('span', undefined);
  const allow = smallButton(text('allow'), styles.allow);
  const done = tick(styles.done);
  const row = (what: string, of: string, ...more: Node[]) => {
    const ring = element('i', styles.ring);
    return { ring, root: element('div', styles.row, ring, element('p', undefined, text(what)), quiet(text(of)), ...more) };
  };
  const answered = row('first', 'firstOf', done, allow);
  const others = [row('second', 'secondOf'), row('third', 'thirdOf')];
  return {
    lasts: 2.3,
    content: [panel(heading(text('heading'), count), element('div', styles.rows, answered.root, ...others.map(({ root }) => root)))],
    draw(t) {
      allow.style.transform = `scale(${pressed(between(t, 0.6, 0.85)).toFixed(4)})`;
      const ticked = between(t, 0.95, 1.05);
      show(done, ticked);
      show(answered.ring, 1 - ticked);
      show(answered.root, 1 - smooth(between(t, 1.15, 1.5)), 0, -26 * easeInOut(between(t, 1.2, 1.65)));
      const up = -ROW_HEIGHT * easeInOut(between(t, 1.35, 1.85));
      for (const { root } of others) root.style.transform = `translateY(${up.toFixed(2)}px)`;
      say(count, t < 1.35 ? '3' : '2');
    },
  };
});
