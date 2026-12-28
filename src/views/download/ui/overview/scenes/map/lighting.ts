import { between, smooth } from '../../../../lib/scene/easing';
import type { Place, ShopMap, User } from './places';

/** A domain that is asked about: how long ago, and how far its light is on, 0..1. */
export interface Focus {
  readonly domain: number;
  readonly since: number;
  readonly strength: number;
}

/** One line on its way from the domain asked about to a domain that uses it: how far it has come, 0..1. */
export interface UseLight extends User {
  readonly reach: number;
}

export interface FocusLight extends Focus {
  readonly users: readonly UseLight[];
}

/** When each line leaves in the play itself, in seconds: once the card has said what it has to say. */
const TOLD = [2.4, 2.9, 3.4] as const;
/** After a press they follow each other closely. */
const FIRST = 0.12;
const NEXT = 0.18;
const TRAVELS = 0.5;
/** After this long nothing a press lit moves any more, however many use the domain. */
export const SETTLED = 1.7;

export const pressLight = ({ domain, since, strength }: Focus, { usersOf }: ShopMap): FocusLight => ({
  domain,
  since,
  strength,
  users: usersOf.get(domain)!.map((user, at) => ({ ...user, reach: smooth(between(since, FIRST + NEXT * at, FIRST + NEXT * at + TRAVELS)) })),
});

/** What the play itself lights: the part two tasks changed, from the first frame on. */
export const toldLight = (domain: number, t: number, { usersOf }: ShopMap): FocusLight => ({
  domain,
  since: t,
  strength: 1,
  users: usersOf.get(domain)!.map((user, at) => ({ ...user, reach: smooth(between(t, TOLD[at]!, TOLD[at]! + TRAVELS)) })),
});

/** What a place is to what is lit: of the domain asked about, or of one that uses it. */
export interface Lit {
  readonly share: number;
  readonly as: 'own' | 'user' | null;
}

const UNLIT: Lit = { share: 0, as: null };

export function litAt({ domain }: Place, lights: readonly FocusLight[]): Lit {
  let lit = UNLIT;
  for (const light of lights) {
    if (domain === light.domain && light.strength > lit.share) lit = { share: light.strength, as: 'own' };
    const reach = light.users.find((user) => user.domain === domain)?.reach ?? 0;
    if (reach * light.strength > lit.share) lit = { share: reach * light.strength, as: 'user' };
  }
  return lit;
}
