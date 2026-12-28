import { afterRest } from '@/shared/lib/scheduling/delays';
import { between, easeInOut, mix, smooth } from '../../../../lib/scene/easing';
import type { MountScene } from '../../../../lib/scene/scene';
import { element, paintedCanvas } from '../../../opening/scenes/element';
import { context, NO_BOX } from '../../../opening/scenes/light';
import shared from '../shared/shared.module.css';
import { cameraBetween, project, type Point } from './camera';
import { makeNote, makePlates, makeUsesCard } from './cards';
import { makeGlows } from './colors';
import { makeLabels, namesWithRoom } from './labels';
import { ARRIVES_AT, cardWidth, cutAt, holds, grown, layOut, LEAVES_AT, SLIM_QUERY, wayOut, type Box, type Layout } from './layout';
import { litAt, pressLight, toldLight, type Focus, type FocusLight } from './lighting';
import styles from './map.module.css';
import { drawGrid, drawLight, drawMarks, drawTies, drawUse, type Frame } from './marks';
import { pixelBudget } from './pixels';
import { readShop } from './places';
import { makePointing } from './pointing';

const TOTAL_MS = 4400;
/** How long the last frame stands before it is drawn once more with every pixel. */
const SHARPENS_AFTER_MS = 160;
/** When the view rises, when the task's card comes, and when the card says what overlaps. */
const RISES = [0.3, 1.8] as const;
const CARD = [1.3, 1.8] as const;
const SAYS = [1.9, 2.3] as const;
/** The soft light is drawn with this share of the page's pixels each way. */
const LIGHT_DENSITY = 0.25;
/** A domain's button is a round this wide, on its mark. */
const BUTTON_HALF = 40;

const NO_WORDS: Box = { left: 0, top: 0, right: 0, bottom: 0 };
const shows = (target: HTMLElement, strength: number) => {
  target.style.opacity = strength.toFixed(3);
  target.style.visibility = strength <= 0 ? 'hidden' : '';
};
const put = (target: HTMLElement, x: number, y: number) => {
  target.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
};

/**
 * Two tasks changed one part of the example shop's map. The view rises from that part until everything
 * that uses it lies in sight, and the task's own card says what the app says. Then the visitor can ask
 * the same of any other part in the picture.
 */
export const mount: MountScene = (stage, { text, textBottom, textRight }) => {
  const shop = readShop();
  const changed = shop.find('payment');
  const canvas = paintedCanvas(styles.canvas);
  const lightCanvas = paintedCanvas(styles.canvas);
  const { labels, nameOf, listOf, measure } = makeLabels(shop, changed, text);
  const plates = makePlates(text);
  const note = makeNote(text);
  const cards = new Map(shop.domains.filter((domain) => domain !== changed).map((domain) => [domain.index, makeUsesCard(domain, shop, { nameOf, listOf }, text)]));
  const buttons = shop.domains.map((domain) => {
    const button = element('button', styles.domain);
    button.type = 'button';
    // It answers, and has its place, only once the map rests.
    button.style.visibility = 'hidden';
    return { domain, button };
  });
  const picture = element('div', styles.picture, lightCanvas, canvas, ...labels.map(({ root }) => root), plates.first, plates.second, note.root, ...cards.values());
  picture.setAttribute('role', 'img');
  picture.setAttribute('aria-label', text('label'));
  const root = element('div', `${shared.root} ${styles.root}`, picture, element('div', undefined, ...buttons.map(({ button }) => button)));
  stage.append(root);

  const paint = context(canvas);
  const paintLight = context(lightCanvas);
  const glows = makeGlows();
  const budget = pixelBudget();
  let box = NO_BOX;
  let sharp = false;
  let time = 0;
  let cancelSharpen = () => {};

  const pointing = makePointing(changed.index, (focused) => draw(TOTAL_MS / 1000, focused), sharpen);

  for (const { domain, button } of buttons) {
    const users = shop.usersOf.get(domain.index)!.map((user) => user.domain);
    const says = users.length ? `${text('uses')}: ${listOf(users)}` : text('unused');
    button.setAttribute('aria-label', `${nameOf(domain)}. ${says}`);
    const press = () => {
      if (time < TOTAL_MS) return;
      cancelSharpen();
      sharp = false;
      pointing.press(domain.index);
    };
    for (const event of ['pointerenter', 'focus', 'click']) button.addEventListener(event, press);
  }

  /** Everything decided once for a stage: the two views, what the edge would cut, and every size of a word. */
  interface Plan {
    readonly layout: Layout;
    readonly words: Box;
    readonly cut: ReadonlySet<number>;
    readonly named: ReadonlySet<number>;
    readonly cardBoxes: ReadonlyMap<number, Box>;
    readonly plate: { readonly first: number; readonly second: number; readonly height: number };
  }
  let plan: Plan | null = null;
  let plannedFor = '';
  function planned(): Plan {
    const { width, height } = box;
    const words: Box = { ...NO_WORDS, right: textRight?.() ?? 0, bottom: textBottom() };
    const slim = window.matchMedia?.(SLIM_QUERY).matches ?? false;
    const now = [width, height, slim, words.right, words.bottom].join();
    if (plan && plannedFor === now) return plan;
    plannedFor = now;
    const all = [[changed.index, note.root] as const, ...cards];
    for (const [, one] of all) {
      one.style.width = `${cardWidth({ width, height, slim })}px`;
      one.style.minHeight = '';
    }
    root.classList.toggle(styles.slim!, slim);
    let tallest = note.root.offsetHeight;
    if (slim) {
      // Under the map they all take the same room, so the map above them never has to move.
      tallest = Math.max(...all.map(([, one]) => one.offsetHeight));
      for (const [, one] of all) one.style.minHeight = `${tallest}px`;
    }
    const layout = layOut({ width, height, slim }, words, tallest, shop, changed);
    measure(layout);
    const cardBoxes = new Map(
      all.map(([domain, one]) => {
        const own = one.offsetHeight;
        const top = Math.round(layout.card.topOf(own));
        const left = Math.round(layout.card.left);
        put(one, left, top);
        return [domain, { left, top, right: left + layout.card.width, bottom: top + own }];
      }),
    );
    const cut = cutAt(layout, { width: layout.card.width, height: Math.max(...all.map(([, one]) => one.offsetHeight)) }, words, new Set([changed.index, ...shop.usersOf.get(changed.index)!.map(({ domain }) => domain)]));
    const named = namesWithRoom(labels, layout, [words, ...cardBoxes.values()], (domain) => cut.has(domain));
    plan = { layout, words, cut, named, cardBoxes, plate: { first: plates.first.offsetWidth, second: plates.second.offsetWidth, height: plates.first.offsetHeight } };
    return plan;
  }

  function draw(t: number, focused: readonly Focus[]) {
    box = budget.fit(canvas, root, box, sharp);
    const { width, height, dpr } = box;
    const { layout, words, cut, named, cardBoxes, plate } = planned();
    const { from, to, stage: { slim } } = layout;
    const rise = easeInOut(between(t, ...RISES));
    const camera = cameraBetween(from, to, rise);
    const lights: readonly FocusLight[] = focused.length ? focused.map((focus) => pressLight(focus, shop)) : [toldLight(changed.index, t, shop)];
    const at = shop.places.map(({ x, y }) => project(camera, x, y)!);
    const lit = shop.places.map((place) => litAt(place, lights));
    /** How far the story of the two tasks is on: it leaves when the visitor asks about another part. */
    const told = lit[changed.index]!.share;
    const leaving = 1 - between(rise, 0.3, 0.9);

    const middle = at[changed.index]!;
    const ring = LEAVES_AT * middle.k;
    const gap = slim ? 14 : 34;
    const firstLeft = Math.max(16, middle.x - ring - gap - plate.first);
    const secondLeft = middle.x + ring + gap;
    const plateTop = middle.y - plate.height / 2;
    put(plates.first, firstLeft, plateTop);
    put(plates.second, secondLeft, plateTop);
    for (const one of [plates.first, plates.second]) one.style.opacity = told.toFixed(3);

    const covers: { box: Box; strength: number }[] = [
      { box: { ...words, right: words.right + 24, bottom: words.bottom + 10 }, strength: 1 },
      { box: { left: firstLeft - 6, top: plateTop - 6, right: firstLeft + plate.first + 6, bottom: plateTop + plate.height + 6 }, strength: told },
      { box: { left: secondLeft - 6, top: plateTop - 6, right: secondLeft + plate.second + 6, bottom: plateTop + plate.height + 6 }, strength: told },
    ];
    /** Right of every name under the changed part, where the line down to the card is free. */
    let clear = 0;
    for (const { place, root: label, reasons, boxAt } of labels) {
      const own = boxAt(at[place.index]!);
      if (reasons && own.top > middle.y) clear = Math.max(clear, own.right + 24);
      const light = lit[place.index]!.share;
      const isChanged = place === changed;
      const strength = named.has(place.index) ? (isChanged ? 1 : rise) * mix(isChanged ? 0.8 : 0.62, 1, light) : 0;
      put(label, own.left, own.top);
      label.style.opacity = strength.toFixed(3);
      if (reasons) reasons.style.opacity = (told * light).toFixed(3);
      if (strength > 0.05) covers.push({ box: grown(own, 6), strength: Math.min(1, strength * 1.6) });
    }

    const seen = shop.places.map((place) => {
      const point: Point = at[place.index]!;
      const shown = cut.has(place.domain) ? leaving : 1;
      if (place.kind === 'domain') return shown;
      return shown * (1 - covers.reduce((most, cover) => (holds(cover.box, point) ? Math.max(most, cover.strength) : most), 0));
    });
    const frame: Frame = { shop, camera, rise, lights, at, seen, lit };

    const lightWidth = Math.round(width * LIGHT_DENSITY);
    const lightHeight = Math.round(height * LIGHT_DENSITY);
    if (lightCanvas.width !== lightWidth || lightCanvas.height !== lightHeight) [lightCanvas.width, lightCanvas.height] = [lightWidth, lightHeight];
    paintLight.setTransform(LIGHT_DENSITY, 0, 0, LIGHT_DENSITY, 0, 0);
    paintLight.clearRect(0, 0, width, height);
    drawLight(paintLight, glows, frame);

    paint.setTransform(dpr, 0, 0, dpr, 0, 0);
    paint.clearRect(0, 0, width, height);
    drawGrid(paint, camera);
    drawMarks(paint, frame);
    for (const { domain, users, strength } of lights) for (const user of users) drawUse(paint, glows, ...lineTo(at[domain]!, at[user.domain]!, cut.has(user.domain), cardBoxes.get(domain)!, user.reach, strength));

    const says = focused.length ? smooth(between(lights.find(({ domain }) => domain === changed.index)?.since ?? 0, 0.1, 0.5)) : smooth(between(t, ...SAYS));
    drawTies(paint, told, (line) => {
      line.moveTo(firstLeft + plate.first, middle.y);
      line.lineTo(middle.x - ring, middle.y);
      line.moveTo(middle.x + ring, middle.y);
      line.lineTo(secondLeft, middle.y);
      if (says <= 0) return;
      // The plate on the right is the task the card is of: one line ties them.
      const after = secondLeft + plate.second;
      const own = cardBoxes.get(changed.index)!;
      line.moveTo(after, middle.y);
      if (!slim) return line.lineTo(mix(after, own.left, says), middle.y);
      const bend = 26;
      const x = Math.min(Math.max(after + 90, clear), width - 40);
      line.lineTo(x - bend, middle.y);
      line.quadraticCurveTo(x, middle.y, x, middle.y + bend);
      line.lineTo(x, mix(middle.y + bend, own.top, says));
    });
    note.says.style.opacity = mix(0.35, 1, says).toFixed(3);
    shows(note.root, told * (focused.length ? 1 : smooth(between(t, ...CARD))));
    for (const [domain, one] of cards) shows(one, lights.find((light) => light.domain === domain)?.strength ?? 0);

    if (t * 1000 >= TOTAL_MS) layButtons(at, cut);
  }

  /** Both ends of a use, and how it is drawn when the part it leads to stands outside the picture. */
  function lineTo(from: Point, to: Point, isCut: boolean, card: Box, reach: number, strength: number): [ends: { from: { x: number; y: number }; to: { x: number; y: number } }, reach: number, strength: number, fades: boolean] {
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const on = (share: number) => ({ x: mix(from.x, to.x, share), y: mix(from.y, to.y, share) });
    const leaves = on((LEAVES_AT * from.k) / length);
    if (!isCut) return [{ from: leaves, to: on(1 - (ARRIVES_AT * to.k) / length) }, reach, strength, false];
    const { share, under } = wayOut(from, to, card, box);
    return [{ from: leaves, to: on(share) }, reach, strength, !under];
  }

  function layButtons(at: readonly Point[], cut: ReadonlySet<number>) {
    for (const { domain, button } of buttons) {
      const { x, y } = at[domain.index]!;
      button.style.visibility = cut.has(domain.index) ? 'hidden' : '';
      put(button, x - BUTTON_HALF, y - BUTTON_HALF);
    }
  }

  function sharpen() {
    cancelSharpen();
    cancelSharpen = afterRest(() => {
      sharp = true;
      draw(TOTAL_MS / 1000, pointing.focused());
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
      draw(ms / 1000, kept);
      if (ms >= TOTAL_MS) sharpen();
    },
    destroy() {
      cancelSharpen();
      pointing.stop();
      for (const one of [canvas, lightCanvas]) [one.width, one.height] = [1, 1];
    },
  };
};
