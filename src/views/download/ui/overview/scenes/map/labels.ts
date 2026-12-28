import type { SceneText } from '../../../../lib/scene/scene';
import { element } from '../../../opening/scenes/element';
import type { Point } from './camera';
import { cardWidth, grown, HALO, margin, meet, type Box, type Layout, type Size } from './layout';
import styles from './map.module.css';
import type { Place, ShopMap } from './places';

/** The words on the map, each an element of the page, so they are as sharp as the words around them. */

export interface Label {
  readonly place: Place;
  readonly root: HTMLElement;
  /** Under the name of a part that uses the changed one: which of its concepts do. */
  readonly reasons: HTMLElement | null;
  /** Its box around the point its domain stands at. */
  boxAt(point: Point): Box;
}

const sizeOf = ({ offsetWidth: width, offsetHeight: height }: HTMLElement): Size => ({ width, height });
const at = (left: number, top: number, { width, height }: Size): Box => ({ left, top, right: left + width, bottom: top + height });

export function makeLabels(shop: ShopMap, changed: Place, text: SceneText) {
  const nameOf = (place: Place) => text(`place-${place.id}`);
  const comma = text('comma');
  // Japanese and Chinese part a list with a full-width mark that holds its own room.
  const space = comma === ',' ? ' ' : '';
  const listOf = (places: readonly number[]) => places.map((one) => nameOf(shop.places[one]!)).join(`${comma}${space}`);
  const reasonsOf = new Map(shop.usersOf.get(changed.index)!.map(({ domain, by }) => [domain, by]));
  /** Where a name stands from its mark, so it lies on no line the play draws. */
  const beside = new Set(['order', 'support']);
  const made = shop.domains.map((place) => {
    const by = reasonsOf.get(place.index);
    const reasons = by ? element('span', styles.reasons, ...by.flatMap((one, index) => [element('span', undefined, `${nameOf(shop.places[one]!)}${index < by.length - 1 ? comma : ''}`), space])) : null;
    const root = element('p', `${styles.label} ${place === changed ? styles.changed : by ? styles.user : ''} ${beside.has(place.id) ? styles.beside : ''}`, element('b', undefined, nameOf(place)), ...(reasons ? [reasons] : []));
    return { place, root, reasons, size: { width: 0, height: 0 } };
  });
  const labels: readonly Label[] = made.map((one) => ({
    place: one.place,
    root: one.root,
    reasons: one.reasons,
    boxAt({ x, y, k }) {
      const { width, height } = one.size;
      if (one.place === changed) return at(x - width / 2, y - 30 * k - 10 - height, one.size);
      // The name's own line is level with its mark, however many lines of reasons follow.
      if (beside.has(one.place.id)) return at(x + HALO * k + 4, y - 22, one.size);
      return at(x - width / 2, y + 22 * k, one.size);
    },
  }));
  return {
    labels,
    nameOf,
    listOf,
    /** Reads every label's size once for a stage; the ones beside their mark give way to the card and to the next part. */
    measure({ stage, rest }: Layout) {
      const edge = stage.slim ? stage.width - 24 : stage.width - margin(stage.width) - cardWidth(stage) - 24;
      for (const one of made) if (!beside.has(one.place.id)) one.size = sizeOf(one.root);
      for (const one of made) {
        if (!beside.has(one.place.id)) continue;
        const { x, y, k } = rest.get(one.place.index)!;
        // The next part's mark and the name under it keep their place.
        const inTheWay = made.flatMap(({ place, size }) => {
          const other = rest.get(place.index)!;
          return other.x > x && Math.abs(other.y - y) < 90 ? [other.x - Math.max(HALO * other.k, size.width / 2) - 12] : [];
        });
        one.root.style.maxWidth = `${Math.max(120, Math.min(edge, ...inTheWay) - x - HALO * k - 4).toFixed(0)}px`;
        one.size = sizeOf(one.root);
      }
    },
  };
}

/** The names that have room in the last view, the ones the play speaks of standing first. */
export function namesWithRoom(labels: readonly Label[], { rest, stage }: Layout, taken: readonly Box[], isCut: (domain: number) => boolean): ReadonlySet<number> {
  const standing = [...taken];
  const shown = new Set<number>();
  for (const { place, reasons, root, boxAt } of [...labels].sort((a, b) => Number(!a.reasons) - Number(!b.reasons))) {
    if (isCut(place.index)) continue;
    const box = boxAt(rest.get(place.index)!);
    const isSpokenOf = reasons !== null || root.classList.contains(styles.changed!);
    if (!isSpokenOf && (box.left < 8 || box.right > stage.width - 8 || standing.some((other) => meet(grown(other, 4), box)))) continue;
    standing.push(box);
    shown.add(place.index);
  }
  return shown;
}
