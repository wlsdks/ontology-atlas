import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '../../../../../../../messages/en/overview.json';
import ja from '../../../../../../../messages/ja/overview.json';
import ko from '../../../../../../../messages/ko/overview.json';
import zh from '../../../../../../../messages/zh/overview.json';
import { cardWidth, HALO, layOut, meet, wayOut, type Box } from './layout';
import { litAt, pressLight, SETTLED } from './lighting';
import { readShop } from './places';
import { USES } from './shop';

const shop = readShop();
const payment = shop.find('payment');
const lit = pressLight({ domain: payment.index, since: SETTLED, strength: 1 }, shop);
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
    for (const { index } of shop.domains) expect(pressLight({ domain: index, since: SETTLED, strength: 1 }, shop).users.every(({ reach }) => reach === 1)).toBe(true);
  });

  it('lights the part asked about and those that use it, and no other', () => {
    expect(litAt(shop.find('refund'), [lit])).toEqual({ share: 1, as: 'own' });
    expect(litAt(shop.find('support'), [lit])).toEqual({ share: 1, as: 'user' });
    expect(litAt(shop.find('catalog'), [lit])).toEqual({ share: 0, as: null });
  });

  it.each([
    [1728, 1085, 320, { left: 0, top: 0, right: 520, bottom: 280 }],
    [1440, 960, 320, { left: 0, top: 0, right: 560, bottom: 260 }],
    [1280, 1240, 260, { left: 0, top: 0, right: 1000, bottom: 215 }],
    [820, 1240, 260, { left: 0, top: 0, right: 788, bottom: 215 }],
  ])('keeps the changed part and everything that uses it clear of the words, the card and the edge at %ix%i', (width, height, noteHeight, words: Box) => {
    const layout = layOut({ width, height, slim: width < 1400 }, words, noteHeight, shop, payment);
    const { left, topOf } = layout.card;
    const card: Box = { left, top: topOf(noteHeight), right: left + cardWidth(layout.stage), bottom: topOf(noteHeight) + noteHeight };
    for (const { index } of [payment, ...lit.users.map(({ domain }) => shop.places[domain]!)]) {
      const { x, y, k } = layout.rest.get(index)!;
      // The mark's ring, and two lines of words under it.
      const own: Box = { left: x - HALO * k, top: y - HALO * k, right: x + HALO * k, bottom: y + 22 * k + 44 };
      expect(own.left > 0 && own.top > 0 && own.right < width && own.bottom < height, idOf(index)).toBe(true);
      expect(meet(own, card) || meet(own, words), idOf(index)).toBe(false);
    }
  });

  it('has a name for every domain and every concept a card lists, in every language, and no other', () => {
    const users = [...shop.usersOf.values()].flat().flatMap(({ by }) => by);
    const keys = [...new Set([...shop.domains.map(({ index }) => index), ...users])].map((index) => `place-${idOf(index)}`).sort();
    for (const { scenes } of [en, ja, ko, zh]) expect(Object.keys(scenes.map).filter((key) => key.startsWith('place-')).sort()).toEqual(keys);
  });
});

describe('a line to a part outside the picture', () => {
  const card: Box = { left: 700, top: 200, right: 900, bottom: 500 };
  const stage = { width: 1000, height: 600 };

  it('goes in under the card that names it', () => {
    expect(wayOut({ x: 100, y: 300 }, { x: 800, y: 300 }, card, stage)).toMatchObject({ under: true });
  });

  it('fades out before the edge when the card is not on its way', () => {
    const { share, under } = wayOut({ x: 100, y: 100 }, { x: 1900, y: 100 }, card, stage);
    expect(under).toBe(false);
    expect(share).toBeCloseTo(0.5, 1);
  });
});
