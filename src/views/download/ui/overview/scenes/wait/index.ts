import { between, easeInOut, easeOut, pressed } from '../../../../lib/scene/easing';
import type { MountScene } from '../../../../lib/scene/scene';
import { element, say, show } from '../../../opening/scenes/element';
import { actButton, layOnStage, light } from '../shared/pieces';
import { MAIL_COMMAND, REFUND_BRANCH, REFUND_FILE, REFUND_SEARCH, REFUND_TEST } from '../shared/shop';
import { cursor, rows, terminal } from '../shared/terminal';
import styles from './wait.module.css';

const TOTAL_MS = 2300;
/** When the agent says what it wants to do, and when it asks. */
const SAYS = 0.5;
const ASKS = 1.1;

const ANSWERS = {
  /** The command runs, and then what came of it is said. */
  allow: { total: 3000, answered: 2 },
  deny: { total: 2100, answered: 1.1 },
} as const;
type Answer = keyof typeof ANSWERS;

/**
 * One task's terminal. The agent wants to run a command, so its question rises from the terminal's
 * foot. Its two buttons are real: answered, the question goes, and what came of it is written below.
 */
export const mount: MountScene = (stage, { text }) => {
  const before = rows.says(text('before'));
  const command = rows.ran(MAIL_COMMAND.join(' '));
  // Said aloud when an answer changes it.
  const said = element('p', styles.said);
  said.setAttribute('role', 'status');
  const after = rows.says('');
  const next = rows.ran(REFUND_TEST);
  const runs = cursor();
  command.append(runs);
  next.append(cursor());
  const record = element(
    'div',
    styles.record,
    rows.asked(text('request')),
    rows.ran(REFUND_SEARCH),
    rows.wrote(REFUND_FILE, 3, 1),
    rows.ran(REFUND_TEST),
    rows.passed('src/mail/refund.test.mjs (6 tests)'),
    before,
  );
  const outcome = element('div', styles.outcome, said, command, after, next);

  const buttons: Record<Answer, HTMLButtonElement> = { allow: actButton('allow', text('allowPress')), deny: actButton('deny', text('denyPress')) };
  buttons.allow.classList.add(styles.allow!);
  const question = element(
    'div',
    styles.question,
    element('p', styles.title, text('asks')),
    element('p', styles.command, MAIL_COMMAND.join(' ')),
    element('p', styles.note, text('purpose')),
    element('div', styles.answers, buttons.allow, buttons.deny, element('span', styles.instead, text('instead'))),
  );

  const task = terminal(text('refund'), REFUND_BRANCH, element('div', styles.body, record, outcome, question));
  const amber = light('amber', styles.amber);
  layOnStage(stage, undefined, [amber], task.root);
  stage.setAttribute('role', 'group');
  stage.setAttribute('aria-label', text('alt'));

  /** `up` is how far the question stands over the terminal's foot. */
  const asks = (up: number) => {
    question.style.transform = `translateY(${((1 - up) * 100).toFixed(2)}%)`;
    question.style.visibility = up > 0 ? '' : 'hidden';
    amber.style.opacity = up.toFixed(3);
    task.is(up > 0.5 ? 'asks' : 'working', text(up > 0.5 ? 'waits' : 'working'));
  };

  const ask = (ms: number) => {
    const t = ms / 1000;
    show(before, easeOut(between(t, SAYS, SAYS + 0.2)));
    asks(easeInOut(between(t, ASKS, ASKS + 0.45)));
    for (const button of Object.values(buttons)) button.style.transform = 'none';
    say(said, '');
    for (const line of [said, command, after, next]) show(line, 0);
  };

  const answer = (kind: Answer) => (ms: number) => {
    const t = ms / 1000;
    const { answered } = ANSWERS[kind];
    const allowed = kind === 'allow';
    ask(TOTAL_MS);
    buttons[kind].style.transform = `scale(${pressed(between(t, 0, 0.22))})`;
    asks(1 - easeInOut(between(t, 0.2, 0.65)));
    if (t >= 0.55) say(said, text(`${kind}Said`));
    show(said, easeOut(between(t, 0.55, 0.85)));
    // A denied command never ran, so it is not written down as one that did.
    command.style.display = allowed ? '' : 'none';
    show(command, easeOut(between(t, 0.75, 0.9)));
    runs.style.opacity = t < answered - 0.1 ? '1' : '0';
    say(after, text(`${kind}Words`));
    show(after, easeOut(between(t, answered, answered + 0.2)));
    show(next, easeOut(between(t, answered + 0.6, answered + 0.8)));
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
