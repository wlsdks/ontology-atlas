import { between, easeOut, mix } from '../../../lib/scene/easing';
import { element, say, show } from '../../opening/scenes/element';
import { code, linesAdded, linesRemoved } from '../scenes/shared/pieces';
import styles from './git.module.css';
import { panel, tick, tile } from './tile-stage';

/** One more file is ticked, and the button says it will commit three. */
export const git = tile('git', (text) => {
  const picked = (name: string, added: number, removed: number) => {
    const on = tick(styles.on);
    const lines = removed ? [linesAdded(added), linesRemoved(removed)] : [linesAdded(added)];
    return { on, root: element('div', styles.file, element('i', styles.box, on), code(name), ...lines) };
  };
  const files = [picked('shipping-fee.ts', 4, 2), picked('shipping-fee.test.ts', 8, 0), picked('shipping-fee.md', 1, 1), picked('package.json', 1, 1)];
  const [, late, , left] = files;
  left!.root.classList.add(styles.left!);
  left!.on.remove();
  const commit = element('p', styles.commit);
  return {
    lasts: 1.9,
    content: [panel(element('p', styles.message, text('message')), commit, ...files.map(({ root }) => root))],
    draw(t) {
      const ticked = easeOut(between(t, 0.6, 0.85));
      show(late!.on, ticked);
      late!.on.style.transform = `scale(${mix(0.7, 1, ticked).toFixed(3)})`;
      say(commit, text('commit', { count: t < 0.95 ? 2 : 3 }));
      commit.style.transform = `scale(${(1 + 0.03 * Math.sin(Math.PI * between(t, 0.95, 1.3))).toFixed(4)})`;
    },
  };
});
