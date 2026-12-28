import { between, easeInOut, mix, smooth } from '../../../../lib/scene/easing';
import type { SceneText } from '../../../../lib/scene/scene';
import { element } from '../../../opening/scenes/element';
import { aroundBlank } from '../blank';
import { BEHIND_SIZE, FRONT_SIZE, TRAVELS } from './flight';
import styles from './teach.module.css';

/** An answer an agent wrote, with one hole in it that waits for a rule. */
export function makeLetter(text: SceneText, key: 'letterFront' | 'letterSecond' | 'letterThird') {
  const [before, after] = aroundBlank(text, key, 'gap');
  const gap = element('span', styles.gap, text('gap'));
  const fill = element('b', styles.fill, text('answer'));
  const tail = element('span', styles.tail, after);
  const root = element('p', undefined, before, element('span', styles.hole, gap, fill), tail);
  /** How far the words after the hole have closed up on the shorter answer. */
  const shut = (since: number) => easeInOut(between(since, TRAVELS - 0.12, TRAVELS + 0.22));
  return {
    root,
    gap,
    fill,
    size: key === 'letterFront' ? FRONT_SIZE : BEHIND_SIZE,
    /** `since` is the seconds since the answer left for this letter, `slack` how much wider the hole is than the answer. */
    draw(since: number, landed: boolean, slack: number) {
      fill.style.opacity = landed ? '1' : '0';
      gap.style.opacity = (1 - smooth(between(since, 0.12, TRAVELS - 0.12))).toFixed(3);
      tail.style.transform = `translateX(${(-slack * shut(since)).toFixed(2)}px)`;
    },
    /** A letter behind stays dim until its answer comes, and keeps its line in the middle as it gets shorter. */
    wait(t: number, since: number, slack: number) {
      root.style.transform = `translateX(${((slack * shut(since)) / 2).toFixed(2)}px)`;
      root.style.opacity = mix(mix(0.75, 0.5, smooth(between(t, 0, 0.5))), 1, smooth(between(since, 0.3, 0.8))).toFixed(3);
    },
  };
}
