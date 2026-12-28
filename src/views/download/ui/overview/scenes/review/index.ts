import { between, easeInOut, easeOut, mix, pressed, smooth } from '../../../../lib/scene/easing';
import type { MountScene } from '../../../../lib/scene/scene';
import { element, say, show } from '../../../opening/scenes/element';
import { icons } from '../shared/icons';
import { actButton, asksMark, code, layOnStage, light } from '../shared/pieces';
import shared from '../shared/shared.module.css';
import { codeThen, codeNow } from './cited-code';
import styles from './review.module.css';

const TOTAL_MS = 3250;
/** What the commit that changed the line says, in the shop's own language of commits. */
const COMMIT = 'fix: count the price before the coupon';

/**
 * The cited lines slide out of "then" into "now", one word changes, and only then is the description
 * questioned. The two answers are real buttons.
 */
export const mount: MountScene = (stage, { text }) => {
  const glow = light('amber', styles.glow);
  const count = element('span', styles.count, '1');
  const tabs = element('div', styles.tabs, element('b', undefined, text('tabReview'), count), element('span', undefined, text('tabUnverified')), element('span', undefined, text('tabMerged')));

  const question = element('p', styles.question, asksMark(), text('question'));
  // Said aloud when an answer changes it.
  const answered = element('p', styles.answered);
  answered.setAttribute('role', 'status');
  const answeredWords = element('span', undefined);
  answered.append(icons.yes(), answeredWords);
  const stamp = element('i', styles.stamp);
  const why = element('p', styles.why, element('span', undefined, text('why')), element('span', undefined, text('when')), element('span', undefined, COMMIT));
  const claim = element('div', styles.claim, question, answered, element('p', styles.statement, text('statement'), stamp), why);

  const yes = actButton('yes', icons.yes(), text('yes'));
  const no = actButton('no', icons.no(), text('no'));
  const answerLines = [yes, element('p', undefined, text('yesDoes')), no, element('p', undefined, text('noDoes'))];
  const answers = element('div', styles.answers, ...answerLines);
  const choice = (key: string) => element('b', undefined, text(key));
  const choices = element('div', styles.choices, choice('byAgent'), choice('byHand'), element('p', undefined, text('stays')));

  const head = (key: string) => element('p', styles.codeHead, element('b', undefined, text(key)), code('src/total.mjs'));
  const heads = [head('then'), head('now')] as const;
  const before = codeThen(heads[0]);
  const after = codeNow(heads[1]);
  const divide = element('i', styles.divide);
  const codes = element('div', styles.codes, after.root, before.root, divide);

  const quieted = [tabs, ...heads];
  layOnStage(stage, undefined, [glow], element('div', `${shared.surface} ${styles.sheet}`, tabs, claim, answers, choices, codes));

  function play(ms: number) {
    const t = ms / 1000;
    after.root.style.transform = `translateX(${(-100 * (1 - easeInOut(between(t, 0.2, 0.9)))).toFixed(3)}%)`;
    after.root.style.opacity = t < 0.15 ? '0' : '1';
    divide.style.opacity = between(t, 0.5, 0.85).toFixed(3);
    after.change(t);
    const marked = easeOut(between(t, 1.3, 1.7));
    before.mark(marked);
    after.mark(marked);

    const told = easeOut(between(t, 1.55, 1.9));
    show(why, told, 5 * (1 - told));
    const asks = easeOut(between(t, 2.15, 2.55));
    show(question, asks, 8 * (1 - asks));
    glow.style.opacity = asks.toFixed(3);
    count.style.opacity = asks.toFixed(3);
    answers.style.visibility = 'visible';
    answerLines.forEach((line, at) => {
      const shown = easeOut(between(t, 2.35 + at * 0.1, 2.7 + at * 0.1));
      show(line, shown, 6 * (1 - shown));
    });
    // The rest steps back while the word changes, and returns with the question.
    const rest = mix(1, 0.55, smooth(between(t, 0.95, 1.3))) + 0.45 * smooth(between(t, 2.45, 3.15));
    for (const part of quieted) part.style.opacity = rest.toFixed(3);
    show(answered, 0);
    say(answeredWords, '');
    show(choices, 0);
    stamp.style.transform = 'scaleX(0)';
  }

  /** The two answers leave together, and nothing of them can be pressed any more. */
  function answersLeave(gone: number) {
    for (const line of answerLines) line.style.opacity = (1 - gone).toFixed(3);
    if (gone >= 1) for (const line of answerLines) line.style.visibility = 'hidden';
  }

  return {
    total: TOTAL_MS,
    ignoresPointer: true,
    draw: play,
    acts: {
      yes: {
        total: 1500,
        draw(ms) {
          const t = ms / 1000;
          play(TOTAL_MS);
          yes.style.transform = `scale(${pressed(between(t, 0, 0.22)).toFixed(4)})`;
          const gone = smooth(between(t, 0.25, 0.55));
          show(question, 1 - gone);
          answersLeave(gone);
          count.style.opacity = (1 - gone).toFixed(3);
          glow.style.opacity = (1 - smooth(between(t, 0.25, 1))).toFixed(3);
          stamp.style.transform = `scaleX(${easeInOut(between(t, 0.4, 0.95)).toFixed(4)})`;
          const said = easeOut(between(t, 0.85, 1.25));
          show(answered, said, 6 * (1 - said));
          if (t >= 0.85) say(answeredWords, text('answered'));
        },
      },
      no: {
        total: 900,
        draw(ms) {
          const t = ms / 1000;
          play(TOTAL_MS);
          no.style.transform = `scale(${pressed(between(t, 0, 0.22)).toFixed(4)})`;
          answersLeave(smooth(between(t, 0.2, 0.45)));
          const offered = easeOut(between(t, 0.4, 0.75));
          show(choices, offered, 6 * (1 - offered));
        },
      },
    },
  };
};
