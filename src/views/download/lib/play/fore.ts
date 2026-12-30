import { atHome, comeForward, FORWARD, STAGE, type ForePart, type Stands } from './chapters';
import { fetchPicture } from './glass';
import { GLIDE } from './light';
import type { Picture } from './pictures';
import styles from './fore.module.css';

const BACK_MS = 460;
/** The window is seen first. */
const FOLLOWS_MS = 140;

/** The part that stands in front of a window of the app: it comes out of its place there and goes back into it. */
export interface Fore {
  resize(across: number, down: number): void;
  show(part: ForePart | undefined, isAtOnce: boolean): Promise<void>;
  remove(): void;
}

interface Standing { part: ForePart; element: HTMLElement }
const moved = ({ x, y, scale }: Stands) => `translate(${x}px, ${y}px) scale(${scale})`;
const isSame = (one: ForePart, other: ForePart) => one.picture === other.picture && one.box.join() === other.box.join();

export function createFore(host: HTMLElement, pictureNamed: (name: string) => Picture, fetch = fetchPicture): Fore {
  let size: readonly [number, number] = [STAGE[0], STAGE[1]];
  let standing: Standing | null = null;
  let asked = 0;

  const stand = ({ part, element }: Standing) => { element.style.transform = moved(comeForward(part, ...size)); };
  const read = ({ part, element }: Standing) => {
    const light = element.lastElementChild as HTMLElement;
    if (part.lit) {
      const [left, top, width, height] = part.lit.map((side) => `${side}px`);
      Object.assign(light.style, { left, top, width, height });
    }
    light.classList.toggle(styles.lit!, part.lit !== undefined);
  };
  const come = (part: ForePart, picture: HTMLElement, isAtOnce: boolean): Standing => {
    const [x, y, width, height] = part.box;
    const element = document.createElement('div');
    element.className = styles.fore!;
    Object.assign(element.style, { width: `${width}px`, height: `${height}px` });
    const sheet = document.createElement('div');
    sheet.className = styles.sheet!;
    Object.assign(sheet.style, { left: `${-x}px`, top: `${-y}px`, width: `${STAGE[0]}px`, height: `${STAGE[1]}px` });
    // The part stands at its own size, so a picture's pixel is the page's.
    sheet.style.setProperty('--u', '1px');
    sheet.append(picture);
    element.append(sheet, document.createElement('i'));
    host.append(element);
    const made = { part, element };
    stand(made);
    if (!isAtOnce) {
      element.classList.add(styles.rises!);
      element.style.animationDelay = `${FOLLOWS_MS}ms`;
      element.animate([{ transform: moved(atHome(part, size[0])) }, { transform: element.style.transform }], { ...FORWARD, fill: 'backwards', delay: FOLLOWS_MS });
      // Its light turns on from where it was off.
      void element.offsetWidth;
    }
    return made;
  };
  const goBack = ({ part, element }: Standing, isAtOnce: boolean) => {
    if (isAtOnce) return element.remove();
    const home = moved(atHome(part, size[0]));
    const run = element.animate([{ transform: element.style.transform, opacity: 1 }, { transform: home, opacity: 1, offset: 0.92 }, { transform: home, opacity: 0 }], { duration: BACK_MS, easing: GLIDE, fill: 'forwards' });
    void Promise.allSettled([run.finished]).then(() => element.remove());
  };

  return {
    resize(across, down) {
      size = [across, down];
      if (standing) stand(standing);
    },
    async show(part, isAtOnce) {
      const turn = ++asked;
      const before = standing;
      if (part && before && isSame(before.part, part)) {
        standing = { ...before, part };
        return read(standing);
      }
      const picture = part ? await fetch(pictureNamed(part.picture)) : null;
      if (turn !== asked) return;
      standing = part && picture ? come(part, picture, isAtOnce) : null;
      if (before) goBack(before, isAtOnce);
      if (standing) read(standing);
    },
    remove() {
      asked += 1;
      host.replaceChildren();
    },
  };
}
