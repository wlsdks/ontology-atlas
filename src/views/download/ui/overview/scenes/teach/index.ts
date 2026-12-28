import { between, mix, pressed, smooth } from '../../../../lib/scene/easing';
import type { MountScene } from '../../../../lib/scene/scene';
import { element, say, show } from '../../../opening/scenes/element';
import { layOnStage, light, placeIn, readPlaces } from '../shared/pieces';
import shared from '../shared/shared.module.css';
import { answerFlight, TYPED_SIZE } from './flight';
import { makeLetter } from './letter';
import styles from './teach.module.css';

const TOTAL_MS = 4600;
/** When the answer leaves for each letter: the one in front first, then each behind it. */
const LEAVES = [1.5, 2.7, 3.4] as const;

/**
 * A made-up letter, answered, with a hole where nobody has said how it is done. The person's answer
 * flies up into the hole, and the letters behind with the same hole take it from there.
 */
export const mount: MountScene = (stage, { text }) => {
  const glow = light('amber', styles.glow);
  const [front, second, third] = [makeLetter(text, 'letterFront'), makeLetter(text, 'letterSecond'), makeLetter(text, 'letterThird')] as const;
  const letters = [front, second, third];
  front.root.classList.add(styles.answer!);
  const rewriting = element('p', styles.rewriting, text('rewriting'));
  const frontSheet = element('div', `${styles.letter} ${styles.front}`, element('p', styles.madeUp, text('madeUp')), rewriting, element('p', styles.got, text('got')), element('p', styles.by, text('by')), front.root);
  const behind = [second, third] as const;

  const answer = text('answer');
  const hint = element('span', styles.hint, text('hint'));
  const typed = element('span', styles.typed);
  const caret = element('i', shared.caret);
  const keep = element('span', `${shared.button} ${shared.paper} ${styles.keep}`, text('keep'));
  const ask = element('div', styles.ask, element('p', styles.question, text('question')), element('div', styles.field, hint, typed, caret), keep);
  const value = element('b', styles.value, answer);
  const kept = element('div', styles.kept, element('span', undefined, text('rules')), element('p', styles.question, text('question')), value);

  const flights = LEAVES.map(() => answerFlight(answer));
  const board = layOnStage(
    stage,
    undefined,
    [glow],
    element('div', `${styles.letter} ${styles.third}`, third.root),
    element('div', `${styles.letter} ${styles.second}`, second.root),
    frontSheet,
    element('div', styles.asked, ask, kept),
    ...flights.map(({ root }) => root),
  );
  const places = readPlaces(board, () => ({
    typed: placeIn(board, typed),
    fills: letters.map(({ fill, gap }) => ({ ...placeIn(board, fill), slack: gap.offsetWidth - fill.offsetWidth })),
  }));

  return {
    total: TOTAL_MS,
    ignoresPointer: true,
    draw(ms) {
      const t = ms / 1000;
      const at = places();
      say(typed, answer.slice(0, Math.round(answer.length * between(t, 0.5, 0.85))));
      typed.style.opacity = t < LEAVES[0] ? '1' : '0';
      hint.style.opacity = t < 0.5 ? '1' : '0';
      caret.style.opacity = t < 1.35 ? '1' : '0';
      keep.style.opacity = mix(0.5, 1, between(t, 0.7, 0.85)).toFixed(3);
      keep.style.transform = `scale(${pressed(between(t, 1.12, 1.36)).toFixed(4)})`;
      show(ask, 1 - smooth(between(t, 1.45, 1.75)));
      show(kept, smooth(between(t, 1.65, 2)));
      glow.style.opacity = (mix(0.55, 1, smooth(between(t, 0.1, 0.7))) * (1 - smooth(between(t, 2.1, 3.4)))).toFixed(3);

      letters.forEach((letter, index) => {
        const leaves = LEAVES[index]!;
        const to = at.fills[index]!;
        // The first answer comes from the person's hand; each next one is passed on by the letter before.
        const from = index ? { ...at.fills[index - 1]!, size: letters[index - 1]!.size } : { x: at.typed.x, y: at.typed.y, size: TYPED_SIZE };
        const landed = flights[index]!.draw(t - leaves, from, { ...to, size: letter.size }, index ? 0.5 : 0);
        letter.draw(t - leaves, landed, to.slack);
      });
      behind.forEach((letter, index) => letter.wait(t, t - LEAVES[index + 1]!, at.fills[index + 1]!.slack));
      rewriting.style.opacity = Math.min(between(t, 2, 2.15), 1 - between(t, 2.6, 2.8)).toFixed(3);
    },
  };
};

