import type { SceneText } from '../../../../lib/scene/scene';
import { element } from '../../../opening/scenes/element';
import { AGENT, EDITS, FILE_LEFT_OUT, linesAfter, REPOSITORY, TEST_COMMAND } from '../../../opening/scenes/window/example';
import { icons, overlapMark } from '../shared/icons';
import { code, dot, emphasized, linesAdded, linesRemoved } from '../shared/pieces';
import shared from '../shared/shared.module.css';
import { PHONE_COMMAND, REFUND_BRANCH, STOCK_COMMAND } from '../shared/shop';
import { newTaskRow, selection, taskListStyles, taskRow } from '../shared/task-list';
import styles from './start.module.css';

/** Every part of the app's window the first scene draws, and nothing of when it moves. */

const lines = ({ added, removed }: { added: number; removed: number }) => element('span', undefined, linesAdded(added), ...(removed ? [linesRemoved(removed)] : []));

export function titleBar(text: SceneText) {
  const lamp = () => element('i', undefined);
  const where = element('span', styles.where, `${REPOSITORY} /`, element('b', undefined, text('screen')));
  const title = element('span', styles.title);
  return { root: element('div', styles.bar, element('span', styles.lamps, lamp(), lamp(), lamp()), where, title), where, title };
}

export function tasks(text: SceneText) {
  const newTask = newTaskRow(text('newTask'));
  const newSelected = selection();
  newTask.prepend(newSelected);
  const freshSelected = selection();
  const finishedSelected = selection();
  const stock = taskRow(text('stock'), { code: STOCK_COMMAND });
  const phone = taskRow(text('phone'), { code: PHONE_COMMAND });
  const fresh = taskRow(text('refund'), { words: text('justStarted') }, { under: [freshSelected] });
  const finished = taskRow(text('free'), { words: text('freeSays') }, { mark: icons.check(), under: [finishedSelected] });
  finished.root.classList.add(styles.finished!);
  const root = element('div', `${taskListStyles.list} ${styles.list}`, newTask, stock.root, phone.root, fresh.root, finished.root);
  return { root, moving: taskListStyles.moving!, newTask, newSelected, freshSelected, finishedSelected, stock, phone, fresh, finished };
}

/** The conversation the new task opens with. */
export const begunTalk = (text: SceneText) =>
  element('div', styles.talk, element('p', styles.asked, text('refund')), element('p', styles.working, dot(), text('working')));

/** The conversation of the task that finished first. */
export function endedTalk(text: SceneText) {
  return element(
    'div',
    styles.talk,
    element('p', styles.asked, text('asked')),
    element(
      'div',
      styles.steps,
      element('p', styles.step, element('span', undefined, text('changedFiles')), element('span', undefined), lines(linesAfter(EDITS.length))),
      ...EDITS.map((edit) => element('p', `${styles.step} ${styles.edit}`, code(edit.name), lines(edit))),
      element('p', `${styles.step} ${styles.ran}`, element('span', undefined, text('ran')), code(TEST_COMMAND)),
      element('p', `${styles.step} ${styles.ran}`, element('span', undefined, text('read')), code(EDITS[1]!.name)),
    ),
    element('p', styles.said, text('said')),
    element('p', styles.ended, element('b', undefined, text('answered')), text('took')),
    element('p', styles.reply, text('reply')),
  );
}

export function reportPane(text: SceneText) {
  const none = element('p', styles.none, text('nothingChanged'));
  const counted = (words: string, count: number) => element('h4', undefined, element('b', undefined, words), String(count));
  const how = element('p', styles.how, element('b', undefined, text('ended')), text('report'));
  const leftOut = element('div', `${styles.finding} ${styles.leftOut}`, counted(text('leftOut'), 1), element('p', undefined, text('leftOutWhat'), ' ', code(FILE_LEFT_OUT)));
  const unchecked = element(
    'div',
    styles.unchecked,
    counted(text('unchecked'), 2),
    element('p', undefined, text('uncheckedPayment')),
    element('p', undefined, text('uncheckedOrders')),
  );
  const changed = element('div', styles.changed, `${text('filesChanged')} ${EDITS.length}`, lines(linesAfter(EDITS.length)));
  const part = text('part');
  const overlapping = element(
    'div',
    `${styles.finding} ${styles.shared}`,
    overlapMark(),
    element('p', undefined, ...emphasized(text('alsoChanged', { part }), part)),
    element('span', undefined, text('phone')),
  );
  const files = element('div', styles.part, element('b', undefined, part), element('p', styles.file, code(EDITS[1]!.name), lines(EDITS[1]!)));
  return { root: element('div', styles.pane, none, how, leftOut, unchecked, changed, overlapping, files), none, how, leftOut, unchecked, changed, overlapping, files };
}

export function newTaskBox(text: SceneText) {
  const typed = element('span', styles.typed);
  const caret = element('i', `${shared.caret} ${styles.caret}`);
  const go = element('span', `${shared.paper} ${styles.go}`, text('start'));
  const agent = element('span', undefined, AGENT);
  const branch = element('span', undefined, icons.branch(), `${text('newBranch')} ${REFUND_BRANCH}`);
  return { root: element('div', styles.box, typed, caret, element('span', styles.with, agent, branch), go), typed, caret, go };
}
