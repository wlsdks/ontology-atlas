import { useEffect, type RefObject } from 'react';
import { cameAt, playedAt, settledAt, wordsAt } from '../../lib/core/deck';
import { OPENS_AT } from '../../lib/core/menu-bar';
import { SCENES, type MeasuredScenes, type SceneId } from '../../lib/core/scenes';
import { between, easeOut, smooth } from '../../lib/scene/easing';
import { followScroll } from '../phone/follow-scroll';
import { scenePoser } from './pose-scene';

const EYE = 'perspective(900px)';
const WORDS_MOVE = 20;
/** The part before goes back and into the dark as the next one comes over it. */
const GOES_BACK = 0.1;
/** When the light behind a part has come: with its pieces, or with the panel that the menu bar opens. */
const LIT: Readonly<Partial<Record<SceneId, readonly [number, number]>>> = { menuBar: [OPENS_AT, OPENS_AT + 0.16] };
const LIT_WITH_PIECES = [-0.4, 0.8] as const;

/** On a phone the five parts are one picture that stays while the finger moves the page: it brings each in, and then what the part shows. */
export function usePhoneTurns(section: RefObject<HTMLElement | null>, measured: MeasuredScenes, isTold: boolean): void {
  useEffect(() => {
    if (!isTold) return undefined;
    const root = section.current!;
    const last = SCENES.length - 1;
    const parts = SCENES.map((id) => {
      const article = root.querySelector<HTMLElement>(`[data-scene="${id}"]`)!;
      const stage = article.querySelector<HTMLElement>('[data-stage]')!;
      return { lit: LIT[id] ?? LIT_WITH_PIECES, article, stage, words: article.querySelector<HTMLElement>('[data-words]')!, glow: article.querySelector<HTMLElement>('[data-glow]')!, poser: scenePoser(stage, id, 'phone', measured) };
    });
    const posed = parts.map(() => -1);
    const draw = (at: number) => {
      const turn = at * SCENES.length;
      parts.forEach(({ lit, article, stage, words, glow, poser }, index) => {
        const come = cameAt(turn, index);
        const gone = index === last ? 0 : cameAt(turn, index + 1);
        const isSeen = come > 0 && gone < 1;
        article.style.visibility = isSeen ? 'visible' : 'hidden';
        if (!isSeen) return;
        const seen = wordsAt(turn, index, last);
        words.style.opacity = String(seen);
        words.style.transform = `translateY(${(1 - seen) * (come < 1 ? WORDS_MOVE : -WORDS_MOVE)}px)`;
        const below = 1 - easeOut(come);
        const back = smooth(gone);
        stage.style.opacity = String(1 - between(gone, 0.45, 1));
        stage.style.transform = below > 0 || back > 0 ? `${EYE} translateY(calc(${below * 112}% - ${back * 26}px)) rotateX(${-34 * below}deg) scale(${1 - GOES_BACK * back})` : 'none';
        const played = playedAt(turn, index);
        glow.style.opacity = String(smooth(come) * (1 - back) * smooth(between(played, ...lit)));
        if (posed[index] === played) return;
        posed[index] = played;
        poser.pose(played);
      });
      return false;
    };
    const follower = followScroll(root, { draw, settle: (at, isForward) => settledAt(at * SCENES.length, isForward, parts.map(({ poser }) => poser.rests())) / SCENES.length });
    return () => {
      follower.stop();
      for (const { article, stage, words, glow, poser } of parts) {
        poser.clear();
        for (const each of [article, stage, words, glow]) for (const property of ['visibility', 'opacity', 'transform']) each.style.removeProperty(property);
      }
    };
  }, [isTold, measured, section]);
}
