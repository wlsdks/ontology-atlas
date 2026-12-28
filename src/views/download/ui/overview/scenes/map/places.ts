import { CONCEPTS, DOMAINS, PIECES, USES } from './shop';

/** One mark on the map. `parent` and `domain` are places in the same list, -1 for none. */
export interface Place {
  readonly index: number;
  readonly kind: 'domain' | 'concept' | 'piece';
  /** Empty for a piece, which has no name here. */
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly parent: number;
  readonly domain: number;
}

/** A domain that uses another, and which of its concepts do. */
export interface User {
  readonly domain: number;
  readonly by: readonly number[];
}

export interface ShopMap {
  readonly places: readonly Place[];
  readonly domains: readonly Place[];
  /** The users of every domain, the one with the most reasons first, then the nearest. */
  readonly usersOf: ReadonlyMap<number, readonly User[]>;
  find(id: string): Place;
}

export function readShop(): ShopMap {
  const places: Place[] = [];
  const byId = new Map<string, Place>();
  const find = (id: string): Place => {
    const place = byId.get(id);
    if (!place) throw new Error(`The example shop has no ${id}`);
    return place;
  };
  const add = (place: Omit<Place, 'index'>) => {
    const added = { ...place, index: places.length };
    places.push(added);
    if (added.id) byId.set(added.id, added);
  };

  for (const [id, x, y] of DOMAINS) add({ kind: 'domain', id, x, y, parent: -1, domain: places.length });
  for (const [id, x, y, domain] of CONCEPTS) {
    const { index } = find(domain);
    add({ kind: 'concept', id, x, y, parent: index, domain: index });
  }
  for (const [x, y, of] of PIECES) {
    const { index, domain } = find(of);
    add({ kind: 'piece', id: '', x, y, parent: index, domain });
  }

  const domains = places.filter(({ kind }) => kind === 'domain');
  const usersOf = new Map(domains.map((domain) => [domain.index, usersIn(domain, places, find)]));
  return { places, domains, usersOf, find };
}

function usersIn(used: Place, places: readonly Place[], find: (id: string) => Place): readonly User[] {
  const by = new Map<number, Set<number>>();
  for (const [userId, usedId] of USES) {
    const user = find(userId);
    if (find(usedId).domain !== used.index || user.domain === used.index) continue;
    by.set(user.domain, (by.get(user.domain) ?? new Set()).add(user.index));
  }
  const away = ({ domain }: User) => Math.hypot(places[domain]!.x - used.x, places[domain]!.y - used.y);
  return [...by].map(([domain, concepts]) => ({ domain, by: [...concepts] })).sort((a, b) => b.by.length - a.by.length || away(a) - away(b));
}
