import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '../../../../../../../messages/en/overview.json';
import ja from '../../../../../../../messages/ja/overview.json';
import ko from '../../../../../../../messages/ko/overview.json';
import zh from '../../../../../../../messages/zh/overview.json';
import { PRESSED, project, shownAt, cameraAt } from './camera';
import { crowdedOut, type NameBox } from './crowding';
import { focusLight, litAt, SETTLED } from './lighting';
import { readShop } from './places';
import { USES } from './shop';

const shop = readShop();
const payment = shop.find('payment');
const lit = focusLight({ domain: payment.index, since: SETTLED, strength: 1 }, shop);
const idOf = (index: number) => shop.places[index]!.id;

describe('the map of the example shop', () => {
  it('names the domains that use Payments, and which of their concepts do', () => {
    const users = shop.usersOf.get(payment.index)!.map(({ domain, by }) => [idOf(domain), by.map(idOf).sort()]);
    expect(Object.fromEntries(users)).toEqual({
      support: ['refund-review'],
      loyalty: ['points-redemption'],
      order: ['order-cancel', 'order-partial-cancel', 'order-placement'],
    });
  });

  it('draws exactly the dependencies the example declares between domains, and no looser relation', () => {
    const folder = 'samples/storefront/capabilities';
    const declared = readdirSync(folder).map((file) => {
      const [, head] = readFileSync(`${folder}/${file}`, 'utf8').split('---\n');
      const uses = /^dependencies: \[(.*)\]$/m.exec(head!)?.[1] ?? '';
      return { id: file.slice(0, -3), domain: /^domain: (.+)$/m.exec(head!)![1], uses: [...uses.matchAll(/capabilities\/([a-z-]+)/g)].map(([, id]) => id!) };
    });
    const domainOf = new Map(declared.map(({ id, domain }) => [id, domain]));
    const between = declared.flatMap(({ id, domain, uses }) => uses.filter((used) => domainOf.get(used) !== domain).map((used) => `${id} ${used}`));
    expect(between.length).toBeGreaterThan(20);
    expect(USES.map((pair) => pair.join(' ')).sort()).toEqual(between.sort());
  });

  it('has settled every domain it can light by the time it stops drawing', () => {
    for (const { index } of shop.domains) {
      const { users } = focusLight({ domain: index, since: SETTLED, strength: 1 }, shop);
      expect(users.every(({ reach, lit: share }) => reach === 1 && share === 1)).toBe(true);
    }
  });

  it('lights a concept that uses the pressed domain more than its neighbours', () => {
    expect(litAt(shop.find('refund-review'), [lit])).toEqual({ share: 1, as: 'user' });
    expect(litAt(shop.find('faq'), [lit])).toMatchObject({ as: 'beside' });
    expect(litAt(shop.find('login'), [lit])).toEqual({ share: 0, as: null });
  });

  it.each([
    ['desktop', 1440, 988],
    ['tablet', 820, 870],
  ])('keeps the pressed domain and all its users in sight at the end on a %s', (_, width, height) => {
    const stage = { width, height, textBottom: 205 };
    const camera = cameraAt(5, stage);
    for (const index of [payment.index, ...lit.users.map(({ domain }) => domain)]) {
      const { x, y } = shop.places[index]!;
      expect(shownAt(project(camera, x, y), stage)).toBe(1);
    }
  });

  it('moves down under a headline of two lines', () => {
    const at = (textBottom: number) => project(cameraAt(PRESSED, { width: 1440, height: 988, textBottom }), payment.x, payment.y)!.y;
    expect(at(255)).toBeGreaterThan(at(205));
    expect(at(120)).toBe(at(205));
  });

  it('has a name for every named place in every language, and no other', () => {
    const keys = shop.places.flatMap(({ id }) => (id ? `place-${id}` : [])).sort();
    for (const { scenes } of [en, ja, ko, zh]) expect(Object.keys(scenes.map).filter((key) => key.startsWith('place-')).sort()).toEqual(keys);
  });
});

describe('names without room', () => {
  const name = (place: number, left: number): NameBox => ({ place, left, right: left + 10, top: 0, bottom: 10 });

  it('gives way to the name before it, and not to one that itself gave way', () => {
    expect([...crowdedOut([name(1, 0), name(2, 5), name(3, 12)], [], 100)]).toEqual([2]);
  });

  it('gives way to the side of the stage', () => {
    expect([...crowdedOut([name(1, -1), name(2, 40), name(3, 91)], [], 100)]).toEqual([1, 3]);
  });

  it('gives way to a mark, but not to its own', () => {
    expect([...crowdedOut([name(1, 0), name(2, 40)], [name(1, 5), name(7, 42)], 100)]).toEqual([2]);
  });
});
