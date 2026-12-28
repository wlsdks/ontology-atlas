import { between, easeInOut, smooth } from '../../../../lib/scene/easing';
import type { MountScene } from '../../../../lib/scene/scene';
import { TEST_COMMAND } from '../../../opening/scenes/window/example';
import { element, say, show } from '../../../opening/scenes/element';
import { icons } from '../shared/icons';
import { asksMark, dot, layOnStage } from '../shared/pieces';
import { cursor, rows } from '../shared/terminal';
import styles from './start.module.css';

const TOTAL_MS = 3700;
/** One thing at a time, in seconds: the tests pass, the report covers the terminal, another task asks. */
const PASSES = 0.7;
const REPORTS = 1.6;
const RISES = 0.6;
const ASKS = 2.9;

const card = (className: string | undefined, mark: Element, name: string, state: HTMLElement) =>
  element('div', `${styles.card} ${className ?? ''}`, element('p', styles.head, element('span', styles.mark, mark), element('span', undefined, name), state));

/**
 * Four tasks as a pile of cards: three show only their name and state, and the one in front is open.
 * It finishes, and the agent's report is the one light surface of the first screen.
 */
export const mount: MountScene = (stage, { text }) => {
  const state = (key: string) => element('span', styles.state, text(key));
  const phone = card(styles.phone, dot(), text('phone'), state('working'));
  const stock = card(styles.stock, dot(), text('stock'), state('working'));

  const refundState = state('waits');
  const refund = card(styles.refund, dot(), text('refund'), refundState);
  const asks = asksMark();
  refund.querySelector(`.${styles.mark}`)!.append(asks);

  const passed = rows.passed('214 tests');
  const command = rows.ran(TEST_COMMAND);
  const runs = cursor();
  command.append(runs);
  const free = card(styles.free, dot(), text('free'), state('working'));
  const report = card(styles.report, icons.check(), text('free'), state('report'));
  report.append(
    element(
      'div',
      styles.told,
      element('p', styles.leftOut, text('leftOut')),
      element('p', styles.line, text('leftOutWhat')),
      element('p', styles.unchecked, element('span', undefined, text('unchecked')), element('span', undefined, text('uncheckedWhat'))),
    ),
  );
  free.append(element('div', styles.rows, rows.asked(text('askedFree')), command, passed), report);

  layOnStage(stage, undefined, [], phone, stock, refund, free);
  stage.setAttribute('role', 'img');
  stage.setAttribute('aria-label', text('alt'));

  return {
    total: TOTAL_MS,
    ignoresPointer: true,
    draw(ms) {
      const t = ms / 1000;
      runs.style.opacity = t < PASSES ? '1' : '0';
      show(passed, smooth(between(t, PASSES, PASSES + 0.2)));
      const up = easeInOut(between(t, REPORTS, REPORTS + RISES));
      report.style.transform = `translateY(${((1 - up) * 100).toFixed(2)}%)`;
      report.style.visibility = up > 0 ? '' : 'hidden';
      const asked = smooth(between(t, ASKS, ASKS + 0.4));
      asks.style.opacity = asked.toFixed(3);
      refund.classList.toggle(styles.waits!, asked > 0.5);
      say(refundState, text(asked > 0.5 ? 'waits' : 'working'));
    },
  };
};
