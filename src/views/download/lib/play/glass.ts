import { createLamp } from './lamp';
import { COMES, GLIDE, GOES, lightOn, OPENS, rowsBetween } from './light';
import type { Box, Lit } from './moments';
import { cutFrom, placeAt, px, type Picture } from './pictures';
import styles from './glass.module.css';
import { writeOver, type Writing } from './writing';

/** How one picture takes the place of another. */
export interface Arrival {
  /** How long it fades in; without it the picture is there at once. */
  fadeMs?: number;
  /** It opens in a circle from here instead, in shares of the picture. */
  opensFrom?: readonly [x: number, y: number];
  /** What stood before fades too: a phone's pictures are parts with nothing around them, so what they do not cover would show. */
  isClear?: boolean;
  /** It comes once the one before has gone, from a little below: of two texts in one place neither can be read. */
  isAfter?: boolean;
  /** Its terminal is written line by line instead. */
  writes?: Writing;
  rows?: { before?: Readonly<Record<string, Box>>; after?: Readonly<Record<string, Box>>; ground: string };
}

/** The light lifts from parts before one gives way to the next, and comes back once it stands: over nothing it would be white. */
const LIFTS_MS = 120;
const OPENS_MS = 880;
const ROWS_MS = 520;
const GONE_MS = 180;
const RISES_BY = 20;

/**
 * The glass a picture of the app stands behind: pictures that give way to one another, rows that
 * travel, and the light over them. The story a visitor plays and a scene that plays by itself both
 * drive this one, and it alone writes into `host`.
 */
export interface Glass {
  resize(size: readonly [width: number, height: number]): void;
  /** Fetches pictures before they are asked for. */
  warm(pictures: readonly Picture[]): void;
  /** Shows a picture once it has come; a later call wins over one still waiting. */
  show(picture: Picture, arrival?: Arrival): Promise<void>;
  light(lit: readonly Lit[], atOnce?: boolean): void;
  remove(): void;
}

/** Where a see-through picture has something, for what is laid over it. */
const shapeOf = ({ file, over }: Picture) =>
  [...(over ? [`url("${over.file}") ${px(over.box[0])} ${px(over.box[1])} / ${px(over.box[2])} ${px(over.box[3])} no-repeat`] : []), `url("${file}") 0 0 / 100% 100% no-repeat`].join(', ');

type Fetch = (picture: Picture) => Promise<HTMLElement | null>;
async function fetchFile(file: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = file;
  image.alt = '';
  image.draggable = false;
  await image.decode();
  return image;
}
/** A picture ready to be drawn in the very next frame, or nothing when it did not come. */
export async function fetchPicture({ file, over }: Picture): Promise<HTMLElement | null> {
  try {
    const [whole, part] = await Promise.all([fetchFile(file), over && fetchFile(over.file)]);
    const element = document.createElement('div');
    element.className = styles.picture!;
    element.append(whole);
    if (part && over) {
      const [x, y, width, height] = over.box;
      Object.assign(part.style, { left: px(x), top: px(y), width: px(width), height: px(height) });
      element.append(part);
    }
    return element;
  } catch {
    return null;
  }
}

export function createGlass(host: HTMLElement, { first, dark, fetch = fetchPicture }: { first?: HTMLElement; dark?: string; fetch?: Fetch } = {}): Glass {
  const canvas = document.createElement('canvas');
  canvas.className = styles.lamp!;
  host.append(canvas);
  const lamp = createLamp(canvas, dark);
  const fetched = new Map<string, Promise<HTMLElement | null>>();
  let across = 1;
  let down = 1;
  let shownNow: Picture | undefined;
  let top: HTMLElement | undefined = first;
  let asked = 0;

  const elementOf = (picture: Picture) => {
    const name = picture.over?.file ?? picture.file;
    let coming = fetched.get(name);
    if (!coming) {
      coming = fetch(picture).then((element) => {
        // One that did not come is asked for again the next time.
        if (!element) fetched.delete(name);
        return element;
      });
      fetched.set(name, coming);
    }
    return coming;
  };

  const takeAway = (picture: HTMLElement | undefined) => {
    if (!picture || picture === top) return;
    if (picture === first) picture.style.visibility = 'hidden';
    else picture.remove();
  };

  const travel = ({ before, after, ground }: NonNullable<Arrival['rows']>, picture: Picture) => {
    const rows = rowsBetween(before, after);
    if (rows.length === 0) return;
    const boxes = rows.map(({ to }) => to);
    const [left, wide] = [boxes[0]![0], boxes[0]![2]];
    const head = Math.min(...boxes.map((box) => box[1]));
    const foot = Math.max(...boxes.map((box) => box[1] + box[3]));
    const layer = document.createElement('div');
    layer.className = styles.rows!;
    const add = ([x, y, width, height]: Box, style: Record<string, string>) => {
      const part = document.createElement('i');
      Object.assign(part.style, { width: px(width), height: px(height), transform: placeAt(x, y) }, style);
      layer.append(part);
      return part;
    };
    add([left, head, wide, foot - head], { background: ground });
    const runs = rows.map(({ from, to, rises }) => {
      const part = add(to, { ...cutFrom(picture, across, to), zIndex: rises ? '1' : '0' });
      return part.animate(from ? [{ transform: placeAt(from[0], from[1]) }, { transform: placeAt(to[0], to[1]) }] : [{ opacity: 0 }, { opacity: 1 }], { duration: ROWS_MS, easing: GLIDE });
    });
    canvas.before(layer);
    void Promise.allSettled(runs.map((run) => run.finished)).then(() => layer.remove());
  };

  return {
    resize([width, height]) {
      across = width;
      down = height;
      lamp.resize(width, height);
    },
    warm: (pictures) => pictures.forEach((picture) => void elementOf(picture)),
    async show(shown, { fadeMs = 0, opensFrom, isClear = false, isAfter = false, writes, rows } = {}) {
      const turn = ++asked;
      const picture = await elementOf(shown);
      if (turn !== asked || !picture || picture === top) return;
      const before = top;
      const written = shownNow;
      top = picture;
      shownNow = shown;
      host.querySelectorAll(`.${styles.rows}, .${styles.writing}`).forEach((layer) => layer.remove());
      if (writes && written && before) {
        const { layer, play } = writeOver(written, shown, writes, [across, down]);
        canvas.before(layer);
        await Promise.allSettled(play().map((run) => run.finished));
        if (turn !== asked) return takeAway(before);
        canvas.before(picture);
        layer.remove();
        return takeAway(before);
      }
      picture.getAnimations().forEach((run) => run.cancel());
      canvas.before(picture);
      // The light would else paint the empty places between the parts.
      const cutLight = () => {
        canvas.style.mask = isClear ? shapeOf(shown) : '';
        canvas.style.opacity = '';
      };
      if (!isClear || fadeMs === 0) cutLight();
      else canvas.style.opacity = '0';
      if (fadeMs === 0) {
        host.querySelectorAll<HTMLElement>(`.${styles.picture}`).forEach(takeAway);
        return takeAway(before);
      }
      if (rows) travel(rows, shown);
      if (isClear) before?.animate([{ opacity: 1 }, { opacity: 0 }], isAfter ? { duration: GONE_MS, easing: GOES, fill: 'forwards' } : { duration: fadeMs, delay: LIFTS_MS, easing: GOES });
      let run: Animation;
      if (opensFrom) {
        picture.style.setProperty('--opens-at', opensFrom.map((share) => `${share * 100}%`).join(' '));
        picture.classList.add(styles.opens!);
        run = picture.animate([{ '--opened': '0%' }, { '--opened': '170%' }] as Keyframe[], { duration: OPENS_MS, easing: OPENS });
      } else if (isAfter) {
        run = picture.animate([{ opacity: 0, transform: placeAt(0, RISES_BY) }, { opacity: 1, transform: placeAt(0, 0) }], { duration: fadeMs, delay: GONE_MS, easing: GLIDE, fill: 'backwards' });
      } else {
        run = picture.animate([{ opacity: 0 }, { opacity: 1 }], { duration: fadeMs, delay: isClear ? LIFTS_MS : 0, easing: COMES, fill: 'backwards' });
      }
      await Promise.allSettled([run.finished]);
      picture.classList.remove(styles.opens!);
      if (turn === asked) cutLight();
      takeAway(before);
    },
    light: (lit, atOnce) => lamp.turnTo(lightOn(lit), atOnce),
    remove() {
      asked += 1;
      lamp.stop();
      host.replaceChildren();
      if (first) first.style.visibility = '';
    },
  };
}
