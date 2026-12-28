import { between } from '../../../../lib/scene/easing';
import type { SceneText } from '../../../../lib/scene/scene';
import { element, say, show } from '../element';
import { lineIcon } from '../line-icon';
import { added, code, removed } from './drawing';
import { addedLines, EDITS, FILE_READ_FIRST, linesAfter, removedLines, TEST_COMMAND } from './example';
import { ARRIVES, arrival, roomMade, type Moment } from './timeline';
import styles from './window.module.css';

/** The lines of the conversation from the top; the first to arrive ends lowest but one. */
const CHANGED_TOP = 84;
const EDIT_TOP = 110;
const EDIT_HEIGHT = 26;
const READ_TOP = 222;
const RAN_TOP = 192;
const READ_RISE = READ_TOP - CHANGED_TOP;

const ARROW_UP = 'M7 11.5v-9M3.2 6.2L7 2.5l3.8 3.7';

function step(top: number, className: string, ...columns: [what: HTMLElement, where: HTMLElement, lines: HTMLElement]) {
  const line = element('div', className, ...columns);
  line.style.top = `${top}px`;
  return line;
}

/** The task as the person's message, what the agent does about it, and its answer. */
export function conversation(text: SceneText) {
  const message = element('div', styles.message, text('task'));

  const words = (key: string) => element('span', undefined, text(key));
  const empty = () => element('span', undefined);
  const read = step(READ_TOP, styles.step!, words('read'), code(text('fileAndMore', { file: FILE_READ_FIRST.name, count: 2 })), empty());

  const changedCount = empty();
  const changedFiles = code();
  const changedAdded = added(0);
  const changedRemoved = removed(0);
  const changed = step(CHANGED_TOP, styles.step!, changedCount, changedFiles, element('span', undefined, changedAdded, changedRemoved));
  const edits = EDITS.map((edit, index) =>
    step(
      EDIT_TOP + EDIT_HEIGHT * index,
      `${styles.step} ${styles.edit}`,
      words('edited'),
      code(edit.path),
      element('span', undefined, added(edit.added), ...(edit.removed ? [removed(edit.removed)] : [])),
    ),
  );
  const ran = step(RAN_TOP, styles.step!, words('ran'), code(text('fileAndMore', { file: TEST_COMMAND, count: 1 })), empty());
  const arriving = [
    { line: changed, at: ARRIVES.changed },
    ...edits.map((line, index) => ({ line, at: ARRIVES.edits[index]! })),
    { line: ran, at: ARRIVES.ran },
  ];

  const said = element('p', styles.said, text('said'));
  const minutes = element('span', undefined);
  const running = element('div', styles.footer, element('span', undefined, element('span', styles.runningDot), minutes));
  const total = linesAfter(EDITS.length);
  const finished = element(
    'div',
    `${styles.footer} ${styles.finished}`,
    element('span', undefined, element('b', undefined, text('answered')), text('took')),
    element('span', undefined, `${text('thisTime')} `, added(total.added), removed(total.removed)),
  );
  const writeBox = element('div', styles.writeBox, text('writeHint'), element('span', undefined, lineIcon([ARROW_UP], { grid: 14, width: 1.5 })));

  return {
    root: element('div', styles.conversation, element('div', undefined, message, read, changed, ...edits, ran, said, running, finished, writeBox)),
    message,
    draw({ t, rest, sent, editsBegun, minutes: minutesSoFar, finished: isFinished }: Moment) {
      show(message, sent ? rest : 0);
      show(read, arrival(t, ARRIVES.read) * rest, roomMade(t) - READ_RISE);
      for (const { line, at } of arriving) {
        const shown = arrival(t, at);
        show(line, shown * rest, 6 * (1 - shown));
      }

      const count = Math.max(1, editsBegun);
      const lines = linesAfter(count);
      say(changedCount, text('changedFiles', { count }));
      say(changedFiles, count > 1 ? text('fileAndMore', { file: EDITS[0]!.name, count: count - 1 }) : EDITS[0]!.name);
      say(changedAdded, addedLines(lines.added));
      say(changedRemoved, removedLines(lines.removed));

      const answered = arrival(t, 3.85, 0.25);
      show(said, answered * rest, 6 * (1 - answered));
      say(minutes, text('minutes', { minutes: minutesSoFar }));
      show(running, sent && !isFinished ? 1 : 0);
      show(finished, between(t, 4, 4.15) * rest);
      writeBox.style.opacity = rest.toFixed(3);
    },
  };
}
