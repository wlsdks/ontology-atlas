import { between, easeOut, mix, smooth } from '../../../lib/scene/easing';
import { element, show } from '../../opening/scenes/element';
import { quiet, tile } from './tile-stage';
import { smallMap, waitingMark } from './small-map';
import styles from './projects.module.css';

/** Three projects' maps; an agent asks in one, and its map is the one that is marked. */
export const projects = tile(
  'projects',
  (text) => {
    const shop = smallMap([
      { x: 0, y: -38, radius: 7, pieces: 4 },
      { x: 35.7, y: 13, radius: 8, pieces: 5 },
      { x: -35.8, y: 12.7, radius: 6, pieces: 3 },
      { x: 0, y: 38, radius: 5.5, pieces: 2 },
    ]);
    const api = smallMap([
      { x: 0, y: -38, radius: 8, pieces: 5 },
      { x: 31.4, y: 21.5, radius: 7, pieces: 4 },
      { x: -30.4, y: 22.7, radius: 6, pieces: 3 },
    ]);
    const docs = smallMap([
      { x: 23.6, y: -29.8, radius: 7, pieces: 4 },
      { x: -1.1, y: 38, radius: 8, pieces: 5 },
    ]);
    const { halo, core } = waitingMark(shop);
    const waits = element('span', styles.waits, text('waits'));
    const calm = quiet(text('count'));
    const asks = element('b', undefined, text('asks'));
    const project = (map: SVGSVGElement, name: string, ...more: Node[]) => element('div', styles.project, map, element('p', undefined, name, ...more));
    const others = [project(api, 'shop-api'), project(docs, 'docs-site')];
    return {
      lasts: 2.3,
      content: [element('p', styles.heading, calm, asks), element('div', styles.row, others[0]!, project(shop, 'shop', waits), others[1]!)],
      draw(t) {
        const marked = easeOut(between(t, 0.6, 1));
        halo.style.opacity = marked.toFixed(3);
        halo.style.transform = `scale(${mix(1.4, 1, marked).toFixed(4)})`;
        core.style.opacity = marked.toFixed(3);
        const told = easeOut(between(t, 0.95, 1.3));
        show(waits, told, 4 * (1 - told));
        show(calm, 1 - between(t, 0.7, 0.85));
        show(asks, between(t, 0.95, 1.15));
        const back = (1 - 0.45 * smooth(between(t, 0.7, 1.1))).toFixed(3);
        for (const other of others) other.style.opacity = back;
      },
    };
  },
  styles.ground,
);
