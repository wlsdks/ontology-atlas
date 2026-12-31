import { useEffect, type RefObject } from 'react';
import { storyAt, type Flight } from '../../lib/phone/story';
import { easeOut, mix } from '../../lib/scene/easing';
import type { StageScene } from '../../lib/scene/fetch-scene';
import type { ReceiptScene, TornSlip } from '../opening/scenes/receipt';
import { poseComputer } from './Computer';
import { followScroll } from './follow-scroll';

export interface StoryParts {
  /** The tall section the finger moves through. */
  section: RefObject<HTMLElement | null>;
  stage: RefObject<HTMLDivElement | null>;
  words: RefObject<HTMLDivElement | null>;
  glow: RefObject<HTMLDivElement | null>;
  /** Holds the slip once it has left the machine: it is moved, and the canvas in it is turned. Safari sees both on one element from a wrong eye. */
  paper: RefObject<HTMLDivElement | null>;
  /** Where the computer and the card stand. */
  place: RefObject<HTMLDivElement | null>;
  computer: RefObject<HTMLDivElement | null>;
  card: RefObject<HTMLDivElement | null>;
}

const PRINTS_ALONE_MS = 1250;
const EYE = 'perspective(900px)';
/** How far the slip rises on its way; more, and it would stand on the sentence above it. */
const RISES = 20;

/**
 * Lets the page's own scroll drive the receipt's story: nothing plays by itself but the slip's first
 * lines, and nothing is drawn while the page rests. `isStill` shows the finished slip and moves nothing.
 */
export function useStory(parts: StoryParts, fetchReceipt: (() => Promise<StageScene<ReceiptScene>>) | null, isStill: boolean): void {
  useEffect(() => {
    const stage = parts.stage.current;
    if (!stage || !fetchReceipt) return;
    let isLeft = false;
    let leave = () => {};
    void fetchReceipt()
      .then((stageReceipt) => {
        if (isLeft) return;
        const scene = stageReceipt(stage);
        leave = isStill ? standStill(scene, stage) : tell(scene, parts);
      })
      // The words, the card and the button stand without the picture.
      .catch(() => stage.replaceChildren());
    return () => {
      isLeft = true;
      leave();
      stage.replaceChildren();
    };
    // The parts are refs, which keep their identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchReceipt, isStill]);
}

function standStill(scene: ReceiptScene, stage: HTMLElement) {
  const watch = new ResizeObserver(() => scene.draw(scene.total));
  watch.observe(stage);
  return () => watch.disconnect();
}

function tell(scene: ReceiptScene, parts: StoryParts) {
  const [section, stage, words, glow, paper, place, computer, card] = [parts.section, parts.stage, parts.words, parts.glow, parts.paper, parts.place, parts.computer, parts.card].map(
    ({ current }) => current!,
  ) as [HTMLElement, HTMLDivElement, HTMLDivElement, HTMLDivElement, HTMLDivElement, HTMLDivElement, HTMLDivElement, HTMLDivElement];
  const sentences = [...words.children] as HTMLElement[];

  let torn: TornSlip | null = null;
  let drawnMs = -1;
  const drawAt = (ms: number) => {
    if (ms !== drawnMs) scene.draw(ms);
    drawnMs = ms;
  };

  /** The slip as a picture of its own, which only has to be moved. It is made while nothing moves: made on its way, it held the finger up. */
  const slipApart = () => {
    if (torn) return torn;
    torn = scene.tear();
    paper.style.width = `${torn.width}px`;
    paper.style.height = `${torn.height}px`;
    paper.replaceChildren(torn.canvas);
    return torn;
  };
  let isAway = false;
  const takeAway = (away: boolean) => {
    if (away === isAway) return;
    isAway = away;
    scene.holdSlip(!away);
    drawnMs = -1;
  };

  const fly = (flight: Flight) => {
    const slip = slipApart();
    takeAway(true);
    drawAt(scene.total);
    const isPaper = flight.side === 'paper';
    const to = { x: place.offsetLeft + place.offsetWidth / 2, y: place.offsetTop + card.offsetTop + card.offsetHeight / 2 };
    const x = mix(slip.x + slip.width / 2, to.x, flight.gone);
    const y = mix(slip.y + slip.height / 2, to.y, flight.gone) - RISES * flight.arc;
    const wide = mix(1, card.offsetWidth / slip.width, flight.gone);
    const high = mix(wide, card.offsetHeight / slip.height, flight.stretched);
    paper.style.opacity = isPaper ? '1' : '0';
    paper.style.transform = `translate(${x - slip.width / 2}px, ${y - slip.height / 2}px)`;
    slip.canvas.style.transform = `rotateX(${-24 * flight.arc}deg) rotateY(${isPaper ? flight.turned : 90}deg) scale(${wide}, ${high})`;
    card.style.opacity = isPaper ? '0' : '1';
    card.style.transform = `${EYE} rotateY(${isPaper ? -90 : flight.turned}deg)`;
    stage.style.transform = `translateY(${flight.sunk * 260}px)`;
    stage.style.opacity = String(flight.machine);
    poseComputer(computer, flight.computer);
  };
  const land = () => {
    takeAway(false);
    for (const part of [paper, card, computer]) part.style.opacity = '0';
    stage.style.transform = '';
    stage.style.opacity = '';
  };

  scene.steady();
  const restsOut = scene.outAt(scene.restsMs);
  // Both pictures come into view with the finger on the glass; drawn then for the first time, they held it up.
  // eslint-disable-next-line no-restricted-syntax -- a picture that is not decoded early only comes a frame later
  for (const picture of place.querySelectorAll('img')) void picture.decode().catch(() => {});
  let alone = 0;
  const follower = followScroll(section, {
    draw(at, elapsed) {
      alone = Math.min(1, alone + elapsed / PRINTS_ALONE_MS);
      const pose = storyAt(at, alone < 1 ? scene.outAt(scene.restsMs * easeOut(alone)) : restsOut);
      pose.words.forEach(({ seen, under }, index) => {
        sentences[index]!.style.opacity = String(seen);
        sentences[index]!.style.transform = `translateY(${under}px)`;
      });
      glow.style.opacity = String(pose.glow);
      if (pose.flight) fly(pose.flight);
      else {
        land();
        drawAt(pose.burnt > 0 ? mix(scene.printedMs, scene.litMs, pose.burnt) : scene.whenOut(pose.printed));
      }
      if (alone === 1) slipApart();
      return alone < 1;
    },
  });
  const resized = new ResizeObserver(() => {
    torn = null;
    drawnMs = -1;
    follower.request();
  });
  resized.observe(stage);
  return () => {
    follower.stop();
    resized.disconnect();
    for (const part of [stage, glow, paper, computer, card, ...sentences]) part.removeAttribute('style');
    paper.replaceChildren();
  };
}
