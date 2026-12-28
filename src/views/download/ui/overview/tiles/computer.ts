import { between, easeInOut, easeOut, mix, pressed } from '../../../lib/scene/easing';
import { element, say, show } from '../../opening/scenes/element';
import { code } from '../scenes/shared/pieces';
import styles from './computer.module.css';
import { heading, panel, quiet, smallButton, swap, tile } from './tile-stage';

/** The example computer's disk, in GB. */
const DISK = 994;
const FREE_BEFORE = 318;
const BUILD_CACHE = 41;

/** Build caches are cleared, and the space they held comes back. */
export const computer = tile('computer', (text) => {
  const share = (gigabytes: number) => `${((gigabytes / DISK) * 100).toFixed(2)}%`;
  const free = element('b', undefined);
  const used = element('i', styles.used);
  const cache = element('i', styles.cache);
  used.style.width = share(DISK - FREE_BEFORE - BUILD_CACHE);
  cache.style.left = used.style.width;
  cache.style.width = share(BUILD_CACHE);
  const clear = smallButton(text('clear'), styles.clear);
  const canClear = element('span', undefined, text('can', { size: BUILD_CACHE }));
  const cleared = element('span', undefined, text('got', { size: BUILD_CACHE }));
  const port = (number: number, name: string, program: string, since: string) => element('p', styles.port, code(String(number)), element('span', undefined, name, quiet(program)), quiet(since));
  return {
    lasts: 2.7,
    content: [
      panel(
        heading(text('disk'), `${DISK} GB`, element('span', styles.free, text('free'), ' ', free)),
        element('div', styles.bar, used, cache),
        element('p', styles.caches, swap(canClear, cleared), clear),
        element('div', styles.ports, heading(text('ports'), '2'), port(3000, 'shop', 'Node.js', text('since')), port(5432, text('db'), 'Postgres', text('sinceDb'))),
      ),
    ],
    draw(t) {
      const back = easeInOut(between(t, 0.95, 1.75));
      const asks = 1 - between(t, 0.9, 1.05);
      show(clear, asks);
      clear.style.transform = `scale(${pressed(between(t, 0.6, 0.85)).toFixed(4)})`;
      show(canClear, asks);
      cache.style.transform = `scaleX(${(1 - back).toFixed(4)})`;
      say(free, `${Math.round(mix(FREE_BEFORE, FREE_BEFORE + BUILD_CACHE, back))} GB`);
      const told = easeOut(between(t, 1.75, 2.05));
      show(cleared, told, 4 * (1 - told));
    },
  };
});
