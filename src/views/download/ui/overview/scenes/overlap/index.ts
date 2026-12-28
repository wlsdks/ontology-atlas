import { between, easeInOut, easeOut, mix, smooth } from '../../../../lib/scene/easing';
import type { MountScene } from '../../../../lib/scene/scene';
import { element, say, show } from '../../../opening/scenes/element';
import { EDITS, linesAfter, type FileEdit } from '../../../opening/scenes/window/example';
import { icons, overlapMark } from '../shared/icons';
import { code, dot, emphasized, layOnStage, light, linesAdded, linesRemoved } from '../shared/pieces';
import styles from './overlap.module.css';

type Changed = Pick<FileEdit, 'name' | 'added' | 'removed'>;

const [COUPON, TOTAL, TOTAL_TEST] = EDITS as readonly [FileEdit, FileEdit, FileEdit];
/** What the phone search changed: its own file, and then another file of the part the other task changed. The app names a shared file instead of its part. */
const LIST: Changed = { name: 'list.mjs', added: 2, removed: 1 };
const PAYER: Changed = { name: 'payer.mjs', added: 1, removed: 1 };

/** The drawn width of one changed line, and how far apart the two tasks stand at first. */
const LINE_PX = 15;
const APART = 64;
const APART_ON_A_NARROW_PAGE = 20;
const WROTE = 0.7;

function file({ name, added, removed }: Changed) {
  const bar = (lines: number) => {
    const drawn = element('i', undefined);
    drawn.style.width = `${lines * LINE_PX}px`;
    return drawn;
  };
  const lines = element('span', styles.changed, bar(added), bar(removed));
  return { root: element('p', styles.file, code(name), linesAdded(added), removed ? linesRemoved(removed) : element('span', undefined), lines), lines };
}

const part = (top: number, name: string, ...files: HTMLElement[]) => {
  const root = element('div', styles.part, element('h4', undefined, name), ...files);
  root.style.top = `${top}px`;
  return root;
};

/** Two tasks in two folders. The second writes `payer.mjs`, and the two lists meet where they touch the same part. */
export const mount: MountScene = (stage, { text }) => {
  const payments = text('part');
  const also = (task: string) => element('div', styles.also, overlapMark(), element('p', undefined, ...emphasized(text('alsoChanged', { part: payments }), payments)), element('span', undefined, task));

  const count = element('span', undefined);
  const added = linesAdded(0);
  const removed = linesRemoved(0);
  const atWork = dot();
  atWork.classList.add(styles.dot!);
  const phoneName = element('p', styles.name, atWork, element('b', undefined, text('phone')));
  const phoneCount = element('p', styles.count, `${text('filesChanged')} `, count, added, removed);
  const orders = part(172, text('orders'), file(LIST).root);
  const again = file(PAYER);
  const written = part(260, payments, again.root);
  const secondAlso = also(text('free'));
  const second = element('div', `${styles.task} ${styles.second}`, phoneName, phoneCount, secondAlso, orders, written);

  const all = linesAfter(EDITS.length);
  const freeName = element('p', styles.name, icons.check(), element('b', undefined, text('free')));
  const freeCount = element('p', styles.count, `${text('filesChanged')} `, element('span', undefined, String(EDITS.length)), linesAdded(all.added), linesRemoved(all.removed));
  const test = file(TOTAL_TEST).root;
  const folder = part(306, text('folder'), file(COUPON).root);
  const firstAlso = also(text('phone'));
  const first = element('div', `${styles.task} ${styles.first}`, freeName, freeCount, firstAlso, part(176, payments, file(TOTAL).root, test), folder);

  const band = element('div', styles.band);
  const lilac = light('lilac', styles.lilac);
  layOnStage(stage, styles.root, [lilac], second, first, band);
  stage.setAttribute('role', 'img');
  stage.setAttribute('aria-label', text('alt'));

  const quiet = [phoneName, phoneCount, orders, freeName, freeCount, test, folder];

  return {
    total: 4400,
    ignoresPointer: true,
    draw(ms) {
      const t = ms / 1000;
      const beside = (window.innerWidth - stage.offsetWidth) / 2;
      const apart = (1 - easeInOut(between(t, 1.45, 2.15))) * (beside > APART / 2 ? APART : APART_ON_A_NARROW_PAGE);
      first.style.transform = `translateX(${(-apart).toFixed(2)}px)`;
      second.style.transform = `translateX(${apart.toFixed(2)}px)`;

      // The two corners that meet are square only where they meet.
      const corner = `${Math.min(14, apart).toFixed(1)}px`;
      first.style.borderTopRightRadius = corner;
      second.style.borderBottomLeftRadius = corner;

      const files = t < WROTE ? [LIST] : [LIST, PAYER];
      const total = (of: 'added' | 'removed') => files.reduce((sum, one) => sum + one[of], 0);
      say(count, String(files.length));
      say(added, `+${total('added')}`);
      say(removed, `−${total('removed')}`);
      const wrote = easeOut(between(t, WROTE, 1.05));
      show(written, wrote, 8 * (1 - wrote));
      again.lines.style.transform = `scaleX(${wrote.toFixed(3)})`;

      const lit = easeOut(between(t, 2.2, 2.75));
      band.style.transform = `scaleX(${lit.toFixed(4)})`;
      band.style.opacity = between(t, 2.2, 2.3).toFixed(3);
      lilac.style.opacity = lit.toFixed(3);
      const told = easeOut(between(t, 2.6, 3));
      for (const line of [firstAlso, secondAlso]) show(line, told, 6 * (1 - told));

      const dim = mix(1, 0.5, smooth(between(t, 1.3, 1.8))) + 0.5 * smooth(between(t, 3.5, 4.3));
      for (const one of quiet) one.style.opacity = dim.toFixed(3);
    },
  };
};
