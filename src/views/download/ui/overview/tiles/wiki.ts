import { between, easeInOut, easeOut, pressed } from '../../../lib/scene/easing';
import { element, show } from '../../opening/scenes/element';
import { code } from '../scenes/shared/pieces';
import { panel, tile } from './tile-stage';
import styles from './wiki.module.css';

const SOURCE = 'refund-policy.pdf';

/** A citation is pressed, and the page it cites comes up with the cited line marked. */
export const wiki = tile('wiki', (text) => {
  const held = element('i', styles.held);
  const cited = element('span', styles.citation, held, code(SOURCE));
  const mark = element('i', styles.mark);
  const source = element(
    'div',
    styles.source,
    element('p', styles.sourceHead, code(SOURCE), element('span', undefined, text('page'))),
    element('p', undefined, text('article')),
    element('p', undefined, element('span', styles.marked, mark, text('cited'))),
    element('p', undefined, text('rest')),
  );
  return {
    lasts: 2.3,
    content: [panel(element('p', styles.title, text('title')), element('p', undefined, text('rule'), ' ', cited), element('p', styles.next, text('next'))), source],
    draw(t) {
      held.style.opacity = between(t, 0.55, 0.7).toFixed(3);
      cited.style.transform = `scale(${pressed(between(t, 0.55, 0.78)).toFixed(4)})`;
      const opened = easeOut(between(t, 0.85, 1.25));
      show(source, between(t, 0.85, 0.9), 168 * (1 - opened));
      mark.style.transform = `scaleX(${easeInOut(between(t, 1.35, 1.8)).toFixed(4)})`;
    },
  };
});
