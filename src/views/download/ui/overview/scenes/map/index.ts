import { afterRest } from '@/shared/lib/scheduling/delays';
import type { MountScene } from '../../../../lib/scene/scene';
import { element, paintedCanvas } from '../../../opening/scenes/element';
import { context, NO_BOX } from '../../../opening/scenes/light';
import { drawBridge } from './bridge';
import { PRESSED, type Stage } from './camera';
import { makeGlows } from './colors';
import { frameAt, type Frame } from './frame';
import { drawGround } from './ground';
import { focusLight, type Focus } from './lighting';
import styles from './map.module.css';
import { drawMarks, drawPress, drawTwigs } from './marks';
import { makeNames } from './names';
import { pixelBudget } from './pixels';
import { readShop } from './places';
import { makePointing } from './pointing';

const TOTAL_MS = 5000;
/** How long the last frame stands before it is drawn once more with every pixel. */
const SHARPENS_AFTER_MS = 160;
/** A domain's button is this wide, and reaches this far above its mark. */
const BUTTON = { half: 46, above: 34 } as const;

/**
 * The example shop's map, laid out by the app. One domain is pressed and lines light to the domains
 * that use it; then every domain can be pressed by the visitor.
 */
export const mount: MountScene = (stage, { text, textBottom }) => {
  const shop = readShop();
  const pressed = shop.find('payment');
  const heavy = shop.find('payment-authorize');
  const canvas = paintedCanvas(styles.canvas);
  const buttons = shop.domains.map((domain) => {
    const button = element('button', styles.domain);
    button.type = 'button';
    // It answers, and has its place, only once the map rests.
    button.style.visibility = 'hidden';
    return { domain, button };
  });
  const picture = element('div', undefined, canvas);
  picture.setAttribute('role', 'img');
  picture.setAttribute('aria-label', text('label'));
  const root = element('div', styles.root, picture, element('div', undefined, ...buttons.map(({ button }) => button)));
  stage.append(root);

  const paint = context(canvas);
  const glows = makeGlows();
  const names = makeNames(paint, shop, text, getComputedStyle(stage).fontFamily, pressed, TOTAL_MS / 1000);
  const budget = pixelBudget();
  let box = NO_BOX;
  let sharp = false;
  let time = 0;
  let cancelSharpen = () => {};

  const pointing = makePointing(pressed.index, (focused) => draw(TOTAL_MS / 1000, focused), sharpen);

  for (const { domain, button } of buttons) {
    const users = shop.usersOf.get(domain.index)!.map((user) => names.nameOf(shop.places[user.domain]!));
    const says = users.length ? `${text('uses')}: ${users.join(', ')}` : text('unused');
    button.setAttribute('aria-label', `${names.nameOf(domain)}. ${says}`);
    const press = () => {
      if (time < TOTAL_MS) return;
      cancelSharpen();
      sharp = false;
      pointing.press(domain.index);
    };
    for (const event of ['pointerenter', 'focus', 'click']) button.addEventListener(event, press);
  }

  /** What the play itself has lit, at `t` seconds. */
  const played = (t: number): readonly Focus[] => (t > PRESSED ? [{ domain: pressed.index, since: t - PRESSED, strength: 1 }] : []);

  function draw(t: number, focused: readonly Focus[]) {
    box = budget.fit(canvas, root, box, sharp);
    const { width, height, dpr } = box;
    const over: Stage = { width, height, textBottom: textBottom() };
    const frame = frameAt(t, over, shop, pressed, focused.map((focus) => focusLight(focus, shop)));
    paint.setTransform(dpr, 0, 0, dpr, 0, 0);
    paint.clearRect(0, 0, width, height);
    drawGround(paint, glows, frame);
    drawTwigs(paint, frame);
    for (const { domain, users, strength } of frame.lights) {
      for (const user of users) drawBridge(paint, frame.camera, glows, shop.places[domain]!, shop.places[user.domain]!, user.reach, strength);
    }
    drawMarks(paint, frame, heavy);
    drawPress(paint, frame, pressed);
    names.draw(frame);
    if (t * 1000 >= TOTAL_MS) layButtons(frame);
  }

  function layButtons({ at, seen }: Frame) {
    for (const { domain, button } of buttons) {
      const { x, y } = at[domain.index]!;
      // One that has faded out at the stage's edge is not there to press.
      button.style.visibility = seen[domain.index]! < 0.1 ? 'hidden' : '';
      button.style.transform = `translate(${(x - BUTTON.half).toFixed(1)}px,${(y - BUTTON.above).toFixed(1)}px)`;
    }
  }

  function sharpen() {
    cancelSharpen();
    cancelSharpen = afterRest(() => {
      sharp = true;
      const focused = pointing.focused();
      draw(TOTAL_MS / 1000, focused.length ? focused : played(TOTAL_MS / 1000));
    }, SHARPENS_AFTER_MS);
  }

  return {
    total: TOTAL_MS,
    ignoresPointer: true,
    draw(ms) {
      cancelSharpen();
      sharp = false;
      budget.played(ms - time);
      // Drawn again at rest, as for a new width, it keeps what the visitor pressed.
      const kept = ms >= TOTAL_MS && time >= TOTAL_MS ? pointing.focused() : [];
      time = ms;
      if (!kept.length) pointing.reset();
      draw(ms / 1000, kept.length ? kept : played(ms / 1000));
      if (ms >= TOTAL_MS) sharpen();
    },
    destroy() {
      cancelSharpen();
      pointing.stop();
      canvas.width = 1;
      canvas.height = 1;
    },
  };
};
