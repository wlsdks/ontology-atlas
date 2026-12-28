import { element, say } from '../../../opening/scenes/element';
import { icons } from './icons';
import { asksMark, code, dot, linesAdded, linesRemoved } from './pieces';
import styles from './terminal.module.css';

/** A task's own terminal: its name and branch over what the agent runs and says in it. */

export type TaskState = 'working' | 'asks' | 'done';

export function terminal(name: string, branch: string, ...content: Node[]) {
  const marks: Record<TaskState, Element> = { working: dot(), asks: asksMark(), done: icons.check() };
  const state = element('span', styles.state);
  const root = element('div', styles.terminal, element('p', styles.head, element('span', styles.mark, ...Object.values(marks)), element('b', undefined, name), code(branch), state), ...content);
  return {
    root,
    /** What the task does now: its mark, and the words at the right of its head. */
    is(now: TaskState, words: string) {
      for (const [of, mark] of Object.entries(marks)) (mark as HTMLElement | SVGElement).style.opacity = of === now ? '1' : '0';
      root.classList.toggle(styles.waits!, now === 'asks');
      say(state, words);
    },
  };
}

/** The rows of a terminal: what was asked, what ran, what came out, which file changed, and what the agent says. */
export const rows = {
  asked: (words: string) => element('p', `${styles.row} ${styles.asked}`, words),
  ran: (command: string) => element('p', `${styles.row} ${styles.ran}`, command),
  passed: (words: string) => element('p', `${styles.row} ${styles.passed}`, `✓ ${words}`),
  wrote: (path: string, added: number, removed: number) => element('p', `${styles.row} ${styles.wrote}`, path, linesAdded(added), linesRemoved(removed)),
  says: (words: string) => element('p', styles.row, words),
};

/** The block that stands after a command while it runs. */
export const cursor = () => element('i', styles.cursor);
