import { mix } from '../../../../lib/scene/easing';
import type { SceneText } from '../../../../lib/scene/scene';
import { element, say } from '../element';
import { lineIcon } from '../line-icon';
import { AGENT, BRANCH } from './example';
import type { Moment } from './timeline';
import styles from './window.module.css';

const CHECK = 'M4.5 8.3l2.3 2.3 4.7-5.2';

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Where a box stands in the screen around it, without the move the last frame gave it. */
function boxWithin(screen: DOMRect, target: HTMLElement): Box {
  target.style.transform = 'none';
  const { left, top, width, height } = target.getBoundingClientRect();
  return { left: left - screen.left, top: top - screen.top, width, height };
}

const NO_BOX: Box = { left: 0, top: 0, width: 1, height: 1 };

/**
 * The form a job is written in. Once started, its box closes onto the message it becomes, while the
 * written sentence, a layer of its own above every panel, travels there without changing size.
 */
export function newJob(text: SceneText, message: HTMLElement) {
  const task = text('task');
  const backdrop = element('div', styles.formBackdrop);
  const branch = element('span', undefined, text('branch'), element('span', undefined, BRANCH));
  const choices = element('span', styles.formChoices, AGENT, branch);
  const start = element('span', styles.start, text('start'));
  const box = element('div', styles.formBox, choices, start);
  const notes = element('div', styles.notes, element('p', undefined, text('safe')), element('p', undefined, lineIcon([CHECK], { grid: 16, width: 1.7 }), text('ask')));
  const root = element('div', styles.form, backdrop, box, notes);

  const written = element('span', undefined);
  const caret = element('span', styles.caret);
  const sentence = element('div', styles.sentence, written, caret);
  sentence.setAttribute('aria-hidden', 'true');

  let from = NO_BOX;
  let to = NO_BOX;

  return {
    root,
    sentence,
    layOut(screen: HTMLElement) {
      const around = screen.getBoundingClientRect();
      from = boxWithin(around, box);
      to = boxWithin(around, message);
    },
    draw({ typed, caretShown, startReady, startPress, controls, travel, sent, formBackdrop }: Moment) {
      say(written, task.slice(0, Math.round(task.length * typed)));
      caret.style.opacity = caretShown ? '1' : '0';
      sentence.style.opacity = sent ? '0' : '1';
      // The sentence keeps the inner margins of the form's box, then those of the message.
      sentence.style.transform = `translate(${mix(from.left + 20, to.left + 14, travel).toFixed(1)}px,${mix(from.top + 18, to.top + 9, travel).toFixed(1)}px)`;

      root.style.visibility = sent ? 'hidden' : 'visible';
      backdrop.style.opacity = formBackdrop.toFixed(3);
      box.style.transform =
        `translate(${((to.left - from.left) * travel).toFixed(1)}px,${((to.top - from.top) * travel).toFixed(1)}px) ` +
        `scale(${mix(1, to.width / from.width, travel).toFixed(4)},${mix(1, to.height / from.height, travel).toFixed(4)})`;
      choices.style.opacity = controls.toFixed(3);
      notes.style.opacity = controls.toFixed(3);
      start.style.opacity = controls.toFixed(3);
      start.style.transform = `scale(${(1 - 0.05 * startPress).toFixed(4)})`;
      start.classList.toggle(styles.startWaiting!, !startReady);
    },
  };
}
