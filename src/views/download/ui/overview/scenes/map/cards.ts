import type { SceneText } from '../../../../lib/scene/scene';
import { element } from '../../../opening/scenes/element';
import { EDITS } from '../../../opening/scenes/window/example';
import { code, linesAdded, linesRemoved } from '../shared/pieces';
import styles from './map.module.css';
import type { Place, ShopMap } from './places';

/** What the second task changed: its own file, then one of the part the first task changed too. */
const LIST = { name: 'list.mjs', added: 2, removed: 1 } as const;
const PAYER = { name: 'payer.mjs', added: 1, removed: 1 } as const;
const TOTAL = EDITS.find(({ name }) => name === 'total.mjs')!;

type Changed = Pick<(typeof EDITS)[number], 'name' | 'added' | 'removed'>;

const lines = ({ added, removed }: Pick<Changed, 'added' | 'removed'>) => [linesAdded(added), linesRemoved(removed)];

/** The two tasks beside the part both changed, each with its file. */
export function makePlates(text: SceneText) {
  const plate = (task: string, file: Changed) => element('div', styles.plate, text(task), element('p', undefined, code(file.name), ...lines(file)));
  return { first: plate('free', TOTAL), second: plate('phone', PAYER) };
}

const card = (name: string, state: string, ...content: Node[]) => element('div', styles.card, element('p', styles.cardHead, element('b', undefined, name), element('span', undefined, state)), element('div', styles.cardBody, ...content));

/** The second task's own list of changed files, as Work shows it: the app's words in the app's order. */
export function makeNote(text: SceneText) {
  const part = (name: string, file: Changed) => element('div', undefined, element('b', undefined, text(name)), element('p', styles.file, code(file.name), ...lines(file)));
  const says = element('p', styles.says, element('b', undefined, text('alsoChanged', { part: text('place-payment') })), text('free'));
  const total = { added: LIST.added + PAYER.added, removed: LIST.removed + PAYER.removed };
  const root = card(text('phone'), text('working'), element('p', styles.file, element('span', undefined, `${text('filesChanged')} 2`), ...lines(total)), says, element('div', styles.pairs, part('place-order', LIST), part('place-payment', PAYER)));
  return { root, says };
}

/** Everything that uses one part of the map, the ones that stand past the picture's edge too. */
export function makeUsesCard(domain: Place, { usersOf, places }: ShopMap, { nameOf, listOf }: { nameOf(place: Place): string; listOf(places: readonly number[]): string }, text: SceneText): HTMLElement {
  const users = usersOf.get(domain.index)!;
  if (!users.length) return card(nameOf(domain), text('unused'), element('p', undefined, text('unusedSays')));
  const row = ({ domain: user, by }: (typeof users)[number]) =>
    element('div', undefined, element('b', undefined, nameOf(places[user]!)), element('p', styles.by, listOf(by)));
  return card(nameOf(domain), text('usedBy', { count: users.length }), element('div', styles.pairs, ...users.map(row)));
}
