import { between, easeInOut, easeOut, mix, pressed, smooth } from '../../../../lib/scene/easing';
import type { MountScene } from '../../../../lib/scene/scene';
import { element, say, show } from '../../../opening/scenes/element';
import { icons } from '../shared/icons';
import { actButton, asksMark, code, dot, layOnStage, light } from '../shared/pieces';
import shared from '../shared/shared.module.css';
import { MAIL_COMMAND, MAIL_SCRIPT, PHONE_COMMAND, REFUND_FILE, REFUND_TEST, STOCK_COMMAND } from '../shared/shop';
import { newTaskRow, selection, taskListStyles, taskRow, type Doing } from '../shared/task-list';
import styles from './wait.module.css';

/** The rows of the list, as `wait.module.css` sets them. */
const ROWS = { newTask: 58, task: 76 };
const TOTAL_MS = 3300;

const ANSWERS = {
  /** The command runs, and then what came of it is said. */
  allow: { total: 2900, answered: 2.05 },
  deny: { total: 2000, answered: 1.2 },
} as const;
type Answer = keyof typeof ANSWERS;

/**
 * The task that asks rises to the top, and its command is the largest thing in the window. Its two
 * buttons are real: answered, the command steps back into the record, and what came of it stands where
 * the question stood.
 */
export const mount: MountScene = (stage, { text }) => {
  const lift = element('i', styles.lift);
  const tint = element('i', styles.tint);
  const asks = asksMark();
  asks.classList.add(styles.asks!);
  const asking = taskRow(text('refund'), { words: text('asks') }, { under: [lift, selection(), tint, asks] });
  asking.root.classList.add(styles.asking!);
  const stock = taskRow(text('stock'), { code: STOCK_COMMAND });
  const phone = taskRow(text('phone'), { code: PHONE_COMMAND });
  const free = taskRow(text('free'), { words: text('freeSays') }, { mark: icons.check() });
  const newTask = newTaskRow(text('newTask'));
  const list = element('div', `${taskListStyles.list} ${styles.list}`, newTask, stock.root, phone.root, free.root, asking.root);

  const before = element('p', styles.words, text('before'));
  const after = element('p', styles.words);
  // Said aloud when an answer changes it.
  const said = element('p', styles.said);
  said.setAttribute('role', 'status');
  const answered = element('b', undefined);
  said.append(answered);
  const workingAt = code();
  const working = element('p', styles.working, dot(), text('working'), workingAt);
  const card = element('div', styles.card);
  const title = element('p', styles.title, text('asks'));
  const command = element('p', styles.command, MAIL_COMMAND.join('\n'));
  const note = element('p', styles.note, text('purpose'), element('span', undefined, text('startsHere')));
  const buttons: Record<Answer, HTMLButtonElement> = { allow: actButton('allow', text('allowPress')), deny: actButton('deny', text('denyPress')) };
  const answers = element('div', styles.answers, buttons.allow, buttons.deny, element('span', styles.instead, text('instead')));
  const talk = element('div', styles.talk, before, said, after, working, card, title, command, note, answers);

  const amber = light('amber', styles.amber);
  layOnStage(stage, styles.root, [amber], element('div', `${shared.surface} ${styles.window}`, list, talk));
  stage.setAttribute('role', 'group');
  stage.setAttribute('aria-label', text('alt'));

  const question = [title, command, note, answers];
  const quiet = [newTask, stock.root, phone.root, free.root];

  /** `up` is how far the asking task has come from its third place to the top. */
  const order = (up: number) => {
    asking.placeAt(2 * (1 - up), ROWS);
    stock.placeAt(up, ROWS);
    phone.placeAt(1 + up, ROWS);
    free.placeAt(3, ROWS);
    lift.style.opacity = Math.sin(Math.PI * up).toFixed(3);
  };
  const waits = (share: number) => {
    asks.style.opacity = share.toFixed(3);
    asking.mark.style.opacity = (1 - share).toFixed(3);
    tint.style.opacity = share.toFixed(3);
    asking.root.classList.toggle(styles.lit!, share > 0.5);
  };
  const works = (share: number, at: string) => {
    show(working, share);
    say(workingAt, at);
  };

  const ask = (ms: number) => {
    const t = ms / 1000;
    const rise = easeOut(between(t, 0.7, 1.1));
    show(before, 1 - smooth(between(t, 0.62, 0.85)));
    say(answered, '');
    show(after, 0);
    works(1 - between(t, 0.5, 0.7), REFUND_FILE);
    show(card, rise, 30 * (1 - rise));
    question.forEach((part, index) => show(part, easeOut(between(t, 0.78 + index * 0.05, 1.14 + index * 0.05)), 30 * (1 - rise)));
    for (const button of Object.values(buttons)) button.style.transform = 'none';
    waits(between(t, 0.85, 1));
    order(easeInOut(between(t, 1.5, 2.1)));
    asking.says(t < 0.85 ? { code: REFUND_FILE } : { words: text('asks') });
    const dim = mix(1, 0.6, smooth(between(t, 1.3, 1.7))) + 0.4 * smooth(between(t, 2.6, 3.2));
    for (const part of quiet) part.style.opacity = dim.toFixed(3);
    amber.style.opacity = easeOut(between(t, 0.95, 2.1)).toFixed(3);
  };

  const answer = (kind: Answer) => (ms: number) => {
    const t = ms / 1000;
    const allowed = kind === 'allow';
    ask(TOTAL_MS);
    buttons[kind].style.transform = `scale(${pressed(between(t, 0, 0.22))})`;
    // The question lets go: its frame, its buttons, its light. The command stays, and steps back into the record.
    const gone = smooth(between(t, 0.2, 0.45));
    show(card, 1 - gone);
    show(title, 1 - gone);
    show(note, 1 - gone);
    show(answers, 1 - gone, 10 * gone);
    amber.style.opacity = (1 - smooth(between(t, 0.2, 0.9))).toFixed(3);
    const back = easeInOut(between(t, 0.35, 0.95));
    command.style.transform = `translateY(${(-14 * back).toFixed(2)}px) scale(${mix(1, 0.67, back).toFixed(4)})`;
    command.style.opacity = mix(1, 0.72, back).toFixed(3);
    show(said, easeOut(between(t, 0.55, 0.9)));
    if (t >= 0.55) say(answered, text(`${kind}Said`));
    waits(1 - between(t, 0.25, 0.45));
    order(1 - easeInOut(between(t, 0.55, 1.15)));

    const { answered: from } = ANSWERS[kind];
    const next: Doing = { code: allowed ? REFUND_FILE : REFUND_TEST };
    const told = easeOut(between(t, from, from + 0.45));
    say(after, text(`${kind}Words`));
    show(after, told, 14 * (1 - told));
    const sends = allowed ? between(t, 0.95, 1.1) * (1 - between(t, 1.85, 2)) : 0;
    const goesOn = between(t, from + 0.55, from + 0.75);
    works(Math.max(sends, goesOn), goesOn > 0 || !allowed ? next.code : MAIL_SCRIPT);
    if (goesOn > 0) asking.says(next);
    else if (allowed) asking.says({ code: `${MAIL_SCRIPT} …` });
    else asking.says({ words: text(t < 0.35 ? 'asks' : 'working') });
  };

  return {
    total: TOTAL_MS,
    ignoresPointer: true,
    draw: ask,
    acts: {
      allow: { total: ANSWERS.allow.total, draw: answer('allow') },
      deny: { total: ANSWERS.deny.total, draw: answer('deny') },
    },
  };
};
