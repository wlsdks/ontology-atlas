import { between, easeInOut, smooth } from '../../../../lib/scene/easing';
import type { SceneText } from '../../../../lib/scene/scene';
import { element, say } from '../../../opening/scenes/element';
import { icons } from '../shared/icons';
import { linesAdded, linesRemoved } from '../shared/pieces';
import { MAIL_COMMAND } from '../shared/shop';
import styles from './start.module.css';
import { MARKED, RAISED, type Line, type Saved, type Task, type TaskId } from './tasks';
import { ASKS, RISES, TESTED } from './timeline';

/** A line's own time to appear, and when its command has been typed. */
const APPEARS = 0.16;
const TYPED = [0.05, 0.5] as const;
/** The lines that stood before the play step back a little for the new ones, and stay legible. */
const STEPPED_BACK = 0.18;
/** The lowest row stands this far over the terminal's edge. */
const UNDER_ROWS = 4;

export const savedLines = ({ added, removed }: Saved) => [linesAdded(added), ...(removed ? [linesRemoved(removed)] : [])];

function drawLine(line: Line) {
  const words = element('span', undefined);
  const root = element('p', `${styles.line} ${styles[line.kind]}`, words);
  if (line.kind === 'saved') {
    words.textContent = line.file.path;
    root.append(...savedLines(line.file));
    return { line, root, words, typed: '', caret: null };
  }
  words.textContent = line.words;
  const caret = line.kind === 'command' ? element('i', styles.caret) : null;
  if (caret) root.append(caret);
  return { line, root, words, typed: line.words, caret };
}

function question(text: SceneText) {
  const answers = element('a', styles.answers, element('span', undefined, text('allow')), element('span', undefined, text('deny')));
  // Part of the picture, but they look like buttons: a press leads to the part where the same two answer.
  answers.href = '#wait';
  answers.tabIndex = -1;
  return element('div', `${styles.raised} ${styles.question}`, element('p', undefined, text('asks')), element('code', undefined, ...MAIL_COMMAND.flatMap((part, index) => [index ? ' ' : '', element('span', undefined, part)])), answers);
}

const report = (text: SceneText) =>
  element(
    'div',
    `${styles.raised} ${styles.report}`,
    element('small', undefined, text('report')),
    element('b', undefined, text('leftOut')),
    element('p', undefined, text('leftOutWhat')),
    element('div', styles.unchecked, element('b', undefined, text('unchecked')), element('p', undefined, text('uncheckedWhat'))),
  );

/** One task's worktree: its name and state over its terminal, whose newest row stands on the lower edge. */
export function terminal(id: TaskId, task: Task, text: SceneText) {
  const mark = element('span', styles.mark, element('i', undefined));
  if (id === 'refund') mark.append(element('b', undefined, '?'));
  if (id === 'free') mark.append(icons.check());
  const name = element('span', styles.name, task.name);
  const branch = element('span', styles.branch, task.branch);
  const state = element('span', styles.state);
  const lines = task.lines.map(drawLine);
  const rows = element('div', styles.rows, ...lines.map(({ root }) => root));
  const screen = element('div', styles.screen, rows);
  const raised = id === 'refund' ? question(text) : id === 'free' ? report(text) : null;
  if (raised) screen.append(raised);
  const head = element('div', styles.head, mark, name, branch, state);
  const root = element('div', `${styles.terminal} ${styles[id]}`, head, screen);

  let heights: readonly number[] = [];
  let rowHeight = 20;
  let room = 0;
  let raisedHeight = 0;

  const stateAt = (t: number) => (id === 'refund' && t >= ASKS ? text('waits') : id === 'free' && t >= TESTED ? text('done') : text('working'));

  return {
    root,
    /** Reads what the page made of the words, once for each size, so a frame measures nothing. */
    measure(row: number) {
      rowHeight = row;
      for (const { words, typed } of lines) if (typed) say(words, typed);
      say(state, stateAt(Infinity));
      branch.style.display = '';
      state.style.display = '';
      // The branch gives way to the name first, then the state, whose mark still says it.
      const isTight = () => name.scrollWidth > name.clientWidth + 1;
      if (isTight()) branch.style.display = 'none';
      if (isTight()) state.style.display = 'none';
      heights = lines.map(({ root: line }) => Math.max(1, Math.round(line.offsetHeight / row)) * row);
      room = screen.clientHeight - UNDER_ROWS;
      if (!raised) return;
      raised.style.height = '';
      // Grown to the last whole line over it, so none is cut, none loses its beginning and none stands empty.
      const free = room - raised.offsetHeight;
      const over = heights.reduceRight(({ sum, isFull }, height) => (isFull || sum + height > free ? { sum, isFull: true } : { sum: sum + height, isFull }), { sum: 0, isFull: false }).sum;
      raisedHeight = room - over;
      raised.style.height = `${raisedHeight + UNDER_ROWS}px`;
    },
    draw(t: number) {
      let filled = 0;
      const last = lines.findLast(({ line }) => t > line.at);
      const isAsking = id === 'refund' && t >= ASKS;
      lines.forEach(({ line, root: row, words, typed, caret }, index) => {
        const shown = line.at < 0 ? 1 : smooth(between(t, line.at, line.at + APPEARS));
        filled += (heights[index] ?? 0) * shown;
        row.style.opacity = (line.at < 0 ? 1 - STEPPED_BACK * between(t, 0.2, 1.6) : shown).toFixed(3);
        if (caret) {
          say(words, line.at < 0 ? typed : typed.slice(0, Math.round(typed.length * between(t, line.at + TYPED[0], line.at + TYPED[1]))));
          caret.style.visibility = last?.root === row && !isAsking ? '' : 'hidden';
        }
        if (line.kind === 'saved' && line.overlaps) row.classList.toggle(styles.overlaps!, t >= MARKED);
      });
      const from = RAISED[id];
      const up = raised && from !== undefined ? easeInOut(between(t, from, from + RISES)) : 0;
      if (raised) {
        raised.style.transform = `translateY(${((1 - up) * 100).toFixed(2)}%)`;
        raised.style.visibility = up > 0 ? '' : 'hidden';
      }
      const free = Math.floor((room - raisedHeight * up) / rowHeight + 0.001) * rowHeight;
      rows.style.transform = `translateY(${Math.min(0, free - filled).toFixed(2)}px)`;
      say(state, stateAt(t));
      root.classList.toggle(styles.waits!, isAsking);
      root.classList.toggle(styles.done!, id === 'free' && t >= TESTED);
    },
  };
}
