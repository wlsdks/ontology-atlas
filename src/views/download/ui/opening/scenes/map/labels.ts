import { between, clamp, easeOut } from '../../../../lib/scene/easing';
import type { SceneText } from '../../../../lib/scene/scene';
import { element } from '../element';
import type { Point } from './camera';
import styles from './map.module.css';
import type { QuietBox } from './quiet';
import { atNight, ECLIPSE, UNCHECKED, type Lights } from './timing';

/** The words that lie on the map, each beside what it names. */

/** The changed files by their stop: their added and removed lines, and where the label stands from the file. */
const CHANGES = [
  { stop: 1, added: 1, removed: 1, x: -46, y: -38 },
  { stop: 3, added: 2, removed: 1, x: -18, y: 20 },
  { stop: 4, added: 4, removed: 0, x: 17, y: -9 },
] as const;

/** What the labels hang on in this frame. */
export interface Anchors {
  readonly stops: readonly { readonly at: number; readonly point: Point }[];
  readonly unchecked: readonly Point[];
  readonly eclipse: Point;
  readonly eclipseRadius: number;
}

const changeShown = (t: number, at: number) => easeOut(between(t, at + 0.05, at + 0.4));
export const uncheckedShown = (t: number, index: number) => easeOut(between(t, UNCHECKED + index * 0.12, UNCHECKED + 0.4 + index * 0.12));

function quietBox(point: Point, x: number, y: number, width: number, height: number, strength: number, margin = 26): QuietBox {
  return { left: point.x + x, top: point.y + y, right: point.x + x + width, bottom: point.y + y + height, strength, margin };
}

/** Where the map gives way to the labels, by the room a label takes and not by its measured size. */
export function quietUnderLabels(t: number, { stops, unchecked, eclipse, eclipseRadius }: Anchors): QuietBox[] {
  return [
    ...CHANGES.map(({ stop, x, y }) => {
      const { at, point } = stops[stop]!;
      return quietBox(point, x * point.k, y, 130, 18, 0.95 * changeShown(t, at));
    }),
    quietBox(eclipse, eclipseRadius * 1.5, -38, 220, 104, between(t, ECLIPSE + 0.2, ECLIPSE + 0.6), 34),
    ...unchecked.map((point) => quietBox(point, 12, -12, 210, 24, between(t, UNCHECKED, UNCHECKED + 0.4))),
  ];
}

function place(label: HTMLElement, x: number, y: number, shown: number) {
  label.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
  label.style.opacity = shown.toFixed(3);
}

/** `names` are the files of the stops, in their order. */
export function makeLabels(text: SceneText, names: readonly string[]) {
  const label = (className: string | undefined, ...children: (Node | string)[]) => element('div', `${styles.label} ${className}`, ...children);
  const changes = CHANGES.map((change) => {
    const { stop, added, removed } = change;
    const made = label(styles.file, names[stop]!, element('span', styles.added, `+${added}`));
    if (removed) made.append(element('span', styles.removed, `−${removed}`));
    return { ...change, made };
  });
  const leftOut = label(
    styles.leftOut,
    element('b', undefined, text('left')),
    element('strong', undefined, text('leftWhat')),
    element('span', undefined, text('leftWhy1'), element('br', undefined), text('leftWhy2')),
  );
  const unchecked = [text('unsureWhat1'), text('unsureWhat2')].map((what) => label(styles.unchecked, element('b', undefined, text('unsure')), what));
  const pointed = label(styles.file);
  const all = [...changes.map(({ made }) => made), leftOut, ...unchecked, pointed];
  for (const one of all) one.setAttribute('aria-hidden', 'true');
  // The picture is spoken as one sentence, which also says what the map shows without words.
  const root = element('div', undefined, ...all);
  root.setAttribute('role', 'img');
  root.setAttribute('aria-label', text('alt'));

  function draw(lights: Lights, width: number, anchors: Anchors) {
    const { t } = lights;
    for (const { stop, x, y, made } of changes) {
      const { at, point } = anchors.stops[stop]!;
      place(made, Math.max(12, point.x + x * point.k), point.y + y, changeShown(t, at) * atNight(lights, 0.9));
    }
    const { eclipse, eclipseRadius } = anchors;
    const told = easeOut(between(t, ECLIPSE + 0.42, ECLIPSE + 0.85));
    const beside = eclipse.x + eclipseRadius * 1.62;
    leftOut.style.width = `${clamp(width - beside - 20, 150, 240)}px`;
    place(leftOut, beside, eclipse.y - 46 + 8 * (1 - told), told);
    unchecked.forEach((made, index) => {
      const point = anchors.unchecked[index]!;
      place(made, point.x + 15 * point.k, point.y - 9, uncheckedShown(t, index));
    });
  }

  /** Names the file under the pointer; null takes the name away. */
  function name(file: { name: string; x: number; y: number; shown: number } | null) {
    if (!file) {
      pointed.style.opacity = '0';
      return;
    }
    if (pointed.textContent !== file.name) pointed.textContent = file.name;
    place(pointed, file.x, file.y, file.shown);
  }

  return { root, draw, name };
}
