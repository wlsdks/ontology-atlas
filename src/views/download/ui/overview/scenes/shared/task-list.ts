import { element, say } from '../../../opening/scenes/element';
import { icons } from './icons';
import { code, dot } from './pieces';
import shared from './shared.module.css';
import styles from './task-list.module.css';

/** The rows' heights as the stylesheet sets them, in the scene's own pixels. */
export interface RowHeights {
  newTask: number;
  task: number;
}

/** What a task's row says it is doing: words, or the command or file it is at. */
export type Doing = { words: string } | { code: string };

const DOING_CODE = `${shared.code}`;

/** One row of the task list. `mark` stands before the name; `under` lies behind both. */
export function taskRow(name: string, doing: Doing, { mark = dot(), under = [] }: { mark?: Element; under?: Node[] } = {}) {
  if (!(mark instanceof SVGElement)) mark.classList.add(styles.dot!);
  const what = 'code' in doing ? code(doing.code) : element('span', undefined, doing.words);
  what.classList.add(styles.doing!);
  const title = element('span', styles.name, name);
  const root = element('div', styles.row, ...under, mark, title, what);
  return {
    root,
    mark: mark as HTMLElement | SVGElement,
    title,
    doing: what,
    says(next: Doing) {
      say(what, 'code' in next ? next.code : next.words);
      what.classList.toggle(DOING_CODE, 'code' in next);
    },
    /** Puts the row under the first one and `index` tasks. */
    placeAt(index: number, { newTask, task }: RowHeights) {
      root.style.transform = `translateY(${(newTask + task * index).toFixed(2)}px)`;
    },
  };
}

export type TaskRow = ReturnType<typeof taskRow>;

/** The row that opens the box for a new task. */
export const newTaskRow = (label: string) => element('div', `${styles.row} ${styles.new}`, icons.plus(), element('span', styles.name, label));

export const selection = () => element('i', styles.selected);

export { styles as taskListStyles };
