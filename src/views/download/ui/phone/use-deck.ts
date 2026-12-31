import { useEffect, type RefObject } from 'react';
import { arrivedAt, settled, wordsAt } from '../../lib/phone/deck';
import { between, easeOut, mix, smooth } from '../../lib/scene/easing';
import { poseComputer } from './Computer';
import { followScroll } from './follow-scroll';

const EYE = 'perspective(900px)';
/** How far a sentence moves as it comes and goes. */
const WORDS_MOVE = 20;
/** A card under others stands this much higher, and is this much smaller, for each one on it. */
const HIGHER = 13;
const SMALLER = 0.055;
/** So many cards are seen under the front one. */
const SEEN_UNDER = 3;

/** Lets the page's scroll lay the cards down one by one, and put the pile into the computer. */
export function useDeck(section: RefObject<HTMLElement | null>, computer: RefObject<HTMLDivElement | null>, isTold: boolean): void {
  useEffect(() => {
    if (!isTold) return undefined;
    const laptop = computer.current!;
    const part = (name: string) => [...section.current!.querySelectorAll<HTMLElement>(`[data-part="${name}"]`)];
    const [words, cards, glow] = [part('words'), part('card'), part('glow')[0]!];
    const last = words.length - 1;

    const draw = (at: number) => {
      const turn = at * last;
      const packs = arrivedAt(turn, last);
      words.forEach((sentence, stop) => {
        const seen = wordsAt(turn, stop);
        const isComing = arrivedAt(turn, stop) < 1;
        sentence.style.opacity = String(seen);
        sentence.style.visibility = seen === 0 ? 'hidden' : 'visible';
        sentence.style.transform = `translateY(${(1 - seen) * (isComing ? WORDS_MOVE : -WORDS_MOVE)}px)`;
      });
      cards.forEach((card, index) => {
        const come = arrivedAt(turn, index);
        const depth = cards.slice(index + 1).reduce((sum, _, later) => sum + smooth(arrivedAt(turn, index + 1 + later)), 0);
        const isSeen = come > 0 && depth < SEEN_UNDER + 1 && packs < 1;
        card.style.visibility = isSeen ? 'visible' : 'hidden';
        if (!isSeen) return;
        const below = 1 - easeOut(come);
        // The cards under the front one leave a moment after it, each on its own way.
        const goes = smooth(between(packs, 0.12 + 0.07 * depth, 0.62 + 0.07 * depth));
        const [down, size] = [below * 118 - Math.sin(Math.PI * goes) * 6, mix(1 - SMALLER * depth, 0.16, goes)];
        card.style.opacity = String((1 - between(depth, SEEN_UNDER, SEEN_UNDER + 1)) * (1 - between(goes, 0.72, 1)));
        card.style.transform = `${EYE} translateY(calc(${down}% - ${HIGHER * depth * (1 - goes)}px)) rotateX(${-46 * below + 30 * Math.sin(Math.PI * goes)}deg) rotateZ(${(index % 2 ? 5 : -5) * below}deg) scale(${size})`;
        card.style.setProperty('--shade', String(0.94 * smooth(between(depth, 0.35, 1)) * (1 - goes)));
        card.style.setProperty('--lit', String(between(come, 0.7, 1) * (1 - between(depth, 0, 0.5))));
      });
      poseComputer(laptop, {
        seen: between(packs, 0, 0.16),
        rises: 1 - easeOut(between(packs, 0, 0.45)),
        opened: easeOut(between(packs, 0, 0.42)),
        dark: 1 - between(packs, 0.62, 0.95),
      });
      glow.style.opacity = String(mix(0.45, 1, between(packs, 0.4, 1)));
      return false;
    };
    const follower = followScroll(section.current!, { draw, settle: (at, isForward) => settled(at * last, isForward) / last });
    return () => {
      follower.stop();
      for (const each of [...words, glow, laptop]) each.removeAttribute('style');
      for (const card of cards) for (const property of ['visibility', 'opacity', 'transform', '--shade', '--lit']) card.style.removeProperty(property);
    };
  }, [computer, isTold, section]);
}
