import { between, easeInOut } from '../../../../lib/scene/easing';
import { element } from '../../../opening/scenes/element';
import styles from './review.module.css';

/** The lines of the shop's code that the description cites. Line 7 is the one that changed. */
const FIRST_LINE = 4;
const BEFORE = ['export function total(items, coupon = 0) {', '  const subtotal = sum(items);', '  const paid = subtotal - coupon;'];
const AFTER = ['  return paid + fee;', '}'];
const OLD_WORD = 'paid';
const NEW_WORD = 'subtotal';
const REST = ' >= LIMIT ? 0 : FEE;';

const line = (number: number, ...content: (Node | string)[]) => element('div', styles.line, element('i', undefined, String(number)), ...content);

function codePane(side: string | undefined, head: HTMLElement, ...changed: (Node | string)[]) {
  const lineMark = element('u', styles.lineMark);
  const wordMark = element('u', styles.wordMark);
  const changedAt = FIRST_LINE + BEFORE.length;
  const changedLine = line(changedAt, lineMark, element('span', undefined, '  const fee = ', ...changed));
  changedLine.classList.add(styles.changed!);
  changedLine.querySelector(`.${styles.word}`)?.prepend(wordMark);
  const root = element(
    'div',
    `${styles.pane} ${side}`,
    head,
    element(
      'div',
      styles.lines,
      ...BEFORE.map((words, at) => line(FIRST_LINE + at, element('span', undefined, words))),
      changedLine,
      ...AFTER.map((words, at) => line(changedAt + 1 + at, element('span', undefined, words))),
    ),
  );
  return {
    root,
    /** How far the changed line is marked, 0..1. */
    mark(share: number) {
      lineMark.style.transform = `scaleX(${share.toFixed(4)})`;
      wordMark.style.opacity = share.toFixed(3);
    },
  };
}

export const codeThen = (head: HTMLElement) => codePane(styles.then, head, element('span', styles.word, OLD_WORD), REST);

/** Starts as the lines of then; `change` puts the new word in, and the rest of the line makes room. */
export function codeNow(head: HTMLElement) {
  const old = element('span', styles.old, OLD_WORD);
  const fresh = element('span', styles.word, NEW_WORD);
  const rest = element('span', styles.rest, REST);
  const pane = codePane(styles.now, head, element('span', styles.place, old, fresh), rest);
  return {
    ...pane,
    change(t: number) {
      const share = between(t, 1.25, 1.5);
      old.style.opacity = (1 - share).toFixed(3);
      fresh.style.opacity = share.toFixed(3);
      const short = (OLD_WORD.length - NEW_WORD.length) * (1 - easeInOut(between(t, 1.17, 1.45)));
      rest.style.transform = short ? `translateX(${short.toFixed(3)}ch)` : 'none';
    },
  };
}
