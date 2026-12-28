import { element } from '../../../opening/scenes/element';
import { mix } from '../../../../lib/scene/easing';
import styles from './shared.module.css';

/** The small pieces of the app the scenes are drawn with. */

/** A file or a command, in letters of one width. */
export const code = (...content: string[]) => element('span', styles.code, ...content);

/** A task at work. */
export const dot = () => element('i', styles.dot);

/** A task that asks for an answer. */
export function asksMark(): HTMLElement {
  const mark = element('i', styles.asks, '?');
  mark.setAttribute('aria-hidden', 'true');
  return mark;
}

export const linesAdded = (count: number) => element('span', styles.added, `+${count}`);
export const linesRemoved = (count: number) => element('span', styles.removed, `−${count}`);

/** A sentence with one of its words in the app's emphasis. The words must stand in the sentence. */
export function emphasized(sentence: string, words: string): (HTMLElement | string)[] {
  const at = sentence.indexOf(words);
  if (at < 0) return [sentence];
  return [sentence.slice(0, at), element('b', undefined, words), sentence.slice(at + words.length)];
}

/** A real button: a press on it plays the scene's act of that name. */
export function actButton(act: string, ...content: (Node | string)[]): HTMLButtonElement {
  const button = element('button', styles.button, ...content);
  button.type = 'button';
  button.dataset.act = act;
  return button;
}

/** A soft light behind the window. Its size and place are the scene's own. */
export const light = (hue: 'amber' | 'lilac', className?: string) => element('div', `${styles.light} ${styles[hue]} ${className ?? ''}`);

/**
 * Puts a scene on its stage. The scene is laid out once, at the width `stage-size.module.css` keeps for
 * it, and drawn smaller where the page has less room. `behind` is not scaled with it.
 */
export function layOnStage(stage: HTMLElement, className: string | undefined, behind: readonly Node[], ...content: (Node | string)[]): HTMLElement {
  const scaled = element('div', styles.scaled, ...content);
  stage.append(element('div', `${styles.root} ${className ?? ''}`, ...behind, scaled));
  return scaled;
}

export interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where an element lies in `root` by layout alone, whatever transform it carries now. */
export function placeIn(root: HTMLElement, target: HTMLElement): Place {
  let x = 0;
  let y = 0;
  for (let at: HTMLElement | null = target; at && at !== root; at = at.offsetParent as HTMLElement | null) {
    x += at.offsetLeft;
    y += at.offsetTop;
  }
  return { x, y, width: target.offsetWidth, height: target.offsetHeight };
}

/** Reads places once for each width of `root`, so a frame measures nothing. */
export function readPlaces<Places>(root: HTMLElement, read: () => Places): () => Places {
  let width = -1;
  let kept: Places;
  return () => {
    if (root.offsetWidth !== width) {
      width = root.offsetWidth;
      kept = read();
    }
    return kept;
  };
}

/** Words that leave one place for another; they take the size of the place they reach. */
export function travelling(words: string, className?: string): HTMLElement {
  const traveller = element('span', `${styles.travelling} ${className ?? ''}`, words);
  traveller.setAttribute('aria-hidden', 'true');
  return traveller;
}

/** Puts travelling words between two places; `lift` raises their way in the middle, `size` is their end size over their first. */
export function carry(traveller: HTMLElement, from: { x: number; y: number }, to: { x: number; y: number }, share: number, { size = 1, lift = 0 } = {}): void {
  const y = mix(from.y, to.y, share) - lift * Math.sin(Math.PI * share);
  traveller.style.transform = `translate(${mix(from.x, to.x, share).toFixed(2)}px, ${y.toFixed(2)}px) scale(${mix(1, size, share).toFixed(4)})`;
}

