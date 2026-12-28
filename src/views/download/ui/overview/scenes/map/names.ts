import { between, clamp, easeOut } from '../../../../lib/scene/easing';
import type { SceneText } from '../../../../lib/scene/scene';
import { FOOT, PRESSED, type Point, type Stage } from './camera';
import { GROUND } from './colors';
import { crowdedOut, markBoxes, meet, type NameBox } from './crowding';
import { frameAt, type Frame } from './frame';
import { COUNT_SAID, focusLight, restingAt, SETTLED } from './lighting';
import type { Place, ShopMap } from './places';

/** The names on the map, each on a dark edge of its own so no line runs through a letter. */

interface Line {
  text: string;
  x: number;
  y: number;
  size: number;
  weight: number;
  align: CanvasTextAlign;
}

interface Named {
  readonly place: Place;
  readonly name: string;
  /** Its width for each pixel of its size. */
  readonly width: number;
}

const DOMAIN_WEIGHT = 640;
const REST_WEIGHT = 460;
/** A concept that uses the pressed domain is named larger and heavier. */
const USER_SIZE = 15;
const USER_WEIGHT = 560;
const LINE_HEIGHT = 1.15;
/** The size every name is laid out at, in pixels. */
const SET_SIZE = 20;
/** A name never comes nearer the stage's side than this. */
const MARGIN = 14;

export function makeNames(paint: CanvasRenderingContext2D, shop: ShopMap, text: SceneText, fontFamily: string, pressed: Place, lasts: number) {
  const nameOf = (place: Place) => text(`place-${place.id}`);
  const widthOf = (words: string, weight: number) => {
    paint.font = `${weight} ${SET_SIZE}px ${fontFamily}`;
    return paint.measureText(words).width / SET_SIZE;
  };
  const named: readonly Named[] = shop.places
    .filter(({ kind }) => kind !== 'piece')
    .map((place) => ({ place, name: nameOf(place), width: widthOf(nameOf(place), place.kind === 'concept' ? REST_WEIGHT : DOMAIN_WEIGHT) }));

  function write({ text: words, x, y, size, weight, align }: Line, ink: string, strength: number) {
    if (strength < 0.02) return;
    // Every name is set at one size and scaled: a font asked for at a new size each frame is laid out anew.
    const scale = size / SET_SIZE;
    paint.save();
    paint.translate(x, y);
    paint.scale(scale, scale);
    paint.font = `${weight} ${SET_SIZE}px ${fontFamily}`;
    paint.textAlign = align;
    paint.textBaseline = 'middle';
    paint.lineJoin = 'round';
    paint.strokeStyle = GROUND;
    paint.lineWidth = Math.max(4 / scale, SET_SIZE * 0.34);
    paint.globalAlpha = strength * 0.72;
    paint.strokeText(words, 0, 0);
    paint.globalAlpha = strength;
    paint.fillStyle = ink;
    paint.fillText(words, 0, 0);
    paint.restore();
  }

  const lettersIn = ({ camera }: Frame) => Math.max(0.82, camera.scale);
  /** How much larger than its usual size a name is written where it stands. */
  const grownAt = (frame: Frame, point: Point) => (point.k / frame.camera.scale) * lettersIn(frame);

  function conceptLine(frame: Frame, { place, name }: Named, point: Point, size: number, weight: number): Line {
    const grown = grownAt(frame, point);
    const way = place.side === 'left' ? -1 : place.side === 'right' ? 1 : 0;
    return {
      text: name,
      x: point.x + way * place.clear * point.k,
      y: point.y + (place.side === 'above' ? -21 : place.side === 'below' ? 21 : 0) * grown,
      size: size * clamp(grown, 0.9, 1.12),
      weight,
      align: way > 0 ? 'left' : way < 0 ? 'right' : 'center',
    };
  }

  function domainLine(frame: Frame, { place, name, width }: Named, point: Point): Line {
    const grown = grownAt(frame, point);
    const size = (place.kind === 'project' ? 15 : 19) * grown;
    const reach = (width * size) / 2 + MARGIN;
    return {
      text: name,
      x: clamp(point.x, reach, frame.stage.width - reach),
      y: point.y + (place.side === 'below' ? 41 : -37) * grown,
      size,
      weight: DOMAIN_WEIGHT,
      align: 'center',
    };
  }

  const boxOf = ({ place, width }: Named, { x, y, size, align }: Line): NameBox => {
    const wide = width * size;
    const left = align === 'left' ? x : align === 'right' ? x - wide : x - wide / 2;
    return { place: place.index, left, right: left + wide, top: y - (size * LINE_HEIGHT) / 2, bottom: y + (size * LINE_HEIGHT) / 2 };
  };

  /** Which concepts have no room for their name at one instant, the domains' names standing first. */
  function crowdedAt(t: number, stage: Stage): ReadonlySet<number> {
    const frame = frameAt(t, stage, shop, pressed, []);
    const lineOf = (one: Named, point: Point) => (one.place.kind === 'concept' ? conceptLine(frame, one, point, 13.5, REST_WEIGHT) : domainLine(frame, one, point));
    const boxes = [...named].sort((a, b) => Number(a.place.kind === 'concept') - Number(b.place.kind === 'concept')).flatMap((one) => {
      const point = frame.at[one.place.index];
      return point && !(one.place.quiet && t === PRESSED) ? [boxOf(one, lineOf(one, point))] : [];
    });
    return crowdedOut(boxes, markBoxes(frame), stage.width);
  }

  /** The domains whose stepped-back names lie under the name of a concept the play lights. */
  function underLitNames(stage: Stage): ReadonlySet<number> {
    const frame = frameAt(lasts, stage, shop, pressed, [focusLight({ domain: pressed.index, since: SETTLED, strength: 1 }, shop)]);
    const placed = named.flatMap((one) => {
      const point = frame.at[one.place.index];
      return point ? [{ one, point, as: frame.lit[one.place.index]!.as }] : [];
    });
    const litNames = placed.filter(({ one, as }) => as === 'user' && one.place.kind === 'concept').map(({ one, point }) => boxOf(one, conceptLine(frame, one, point, USER_SIZE, USER_WEIGHT)));
    return new Set(placed.filter(({ one, point, as }) => !as && one.place.kind !== 'concept' && litNames.some((name) => meet(name, boxOf(one, domainLine(frame, one, point))))).map(({ one }) => one.place.index));
  }

  let laidFor: Stage | null = null;
  let crowded: { above: ReadonlySet<number>; lit: ReadonlySet<number>; under: ReadonlySet<number> } = { above: new Set(), lit: new Set(), under: new Set() };
  /** Decided once for a stage, at the two instants the view stands still, so no name comes and goes on the way. */
  function makeRoom(stage: Stage) {
    if (laidFor && laidFor.width === stage.width && laidFor.height === stage.height && laidFor.textBottom === stage.textBottom) return;
    laidFor = stage;
    crowded = { above: crowdedAt(PRESSED, stage), lit: crowdedAt(lasts, stage), under: underLitNames(stage) };
  }

  function drawDomain(frame: Frame, one: Named, point: Point) {
    const { awake, lit, seen, back, lights, camera, stage } = frame;
    const { index } = one.place;
    write(domainLine(frame, one, point), '#f5f4f0', Math.max(restingAt(0.42, 1, awake[index]!, back, crowded.under.has(index) ? 0 : 0.26), lit[index]!.share) * seen[index]!);
    const focus = lights.find(({ domain }) => domain === index);
    if (!focus) return;
    const count = focus.users.length;
    const said = count ? COUNT_SAID : 0.3;
    // On a tablet a concept stands just below the pressed domain, to its left.
    const x = point.x + 24 * camera.slim;
    const y = Math.min(point.y + 66 * grownAt(frame, point), stage.height - FOOT);
    write({ text: count ? text('usedBy', { count }) : text('unused'), x, y, size: 16 * lettersIn(frame), weight: 600, align: 'center' }, '#c9ccff', focus.strength * easeOut(between(focus.since, said, said + 0.35)));
  }

  function drawConcept(frame: Frame, one: Named, point: Point) {
    const { awake, lit, seen, back, camera } = frame;
    const { place } = one;
    const { share, as } = lit[place.index]!;
    const user = as === 'user';
    // On a tablet the pressed domain's own names would lie over the lines that leave it.
    const ownShown = crowded.lit.has(place.index) ? 0 : 0.85 * (1 - camera.slim);
    const litShown = as === 'own' ? ownShown : user ? 1 : 0;
    const resting = place.quiet || crowded.above.has(place.index) ? 0 : 0.82 * awake[place.index]! * (1 - back);
    const strength = Math.max(resting, litShown * share) * seen[place.index]!;
    write(user ? conceptLine(frame, one, point, USER_SIZE, USER_WEIGHT) : conceptLine(frame, one, point, 13.5, REST_WEIGHT), user ? '#ffe9dc' : '#c9c9ca', strength);
  }

  return {
    nameOf,
    draw(frame: Frame) {
      makeRoom(frame.stage);
      for (const one of named) {
        const point = frame.at[one.place.index];
        if (!point || !frame.seen[one.place.index]) continue;
        if (one.place.kind === 'concept') drawConcept(frame, one, point);
        else drawDomain(frame, one, point);
      }
    },
  };
}
