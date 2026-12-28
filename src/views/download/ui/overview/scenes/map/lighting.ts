import { between, easeInOut, easeOut, mix, smooth } from '../../../../lib/scene/easing';
import type { Place, ShopMap, User } from './places';

/** A domain somebody pressed: how long ago, and how far its light is on, 0..1. */
export interface Focus {
  readonly domain: number;
  readonly since: number;
  readonly strength: number;
}

/** One line on its way from the pressed domain to a domain that uses it. */
export interface UseLight extends User {
  /** How far the line has come. */
  readonly reach: number;
  /** How far the domain it arrived at is lit. */
  readonly lit: number;
  /** Seconds since it arrived; negative before. */
  readonly arrived: number;
}

export interface FocusLight extends Focus {
  readonly own: number;
  readonly users: readonly UseLight[];
}

/** When each line leaves, in seconds after the press, the shortest list first. No domain has more users. */
const LEAVES = [0.22, 0.42, 0.66, 0.8, 0.9, 1, 1.1, 1.2] as const;
const TRAVELS = 0.72;
/** When the pressed domain says how many use it: once the lines of the example have arrived. */
export const COUNT_SAID = 1.6;
/** After this long nothing a press lit moves any more. */
export const SETTLED = 2.4;

export function focusLight({ domain, since, strength }: Focus, { usersOf }: ShopMap): FocusLight {
  return {
    domain,
    since,
    strength,
    own: easeOut(between(since, 0.05, 0.35)) * strength,
    users: usersOf.get(domain)!.map((user, at) => {
      const leaves = LEAVES[at]!;
      return {
        ...user,
        reach: easeInOut(between(since, leaves, leaves + TRAVELS)),
        lit: easeOut(between(since, leaves + TRAVELS - 0.06, leaves + TRAVELS + 0.3)),
        arrived: since - leaves - TRAVELS,
      };
    }),
  };
}

/** What a place is to what is lit: the pressed domain's own, a user of it, or merely near a user. */
export interface Lit {
  readonly share: number;
  readonly as: 'own' | 'user' | 'beside' | null;
}

const UNLIT: Lit = { share: 0, as: null };

export function litAt(place: Place, lights: readonly FocusLight[]): Lit {
  let lit = UNLIT;
  for (const light of lights) {
    if (place.domain === light.domain && light.own > lit.share) lit = { share: light.own, as: 'own' };
    for (const user of light.users) {
      if (place.domain !== user.domain) continue;
      const uses = place.kind === 'domain' || user.by.includes(place.index);
      const share = (uses ? 1 : 0.34) * user.lit * light.strength;
      if (share > lit.share) lit = { share, as: uses ? 'user' : 'beside' };
    }
  }
  return lit;
}

/** How far the rest of the map has stepped back for what is lit. */
export const stepBack = (lights: readonly FocusLight[]): number => lights.reduce((most, { since, strength }) => Math.max(most, smooth(between(since, 0, 0.28)) * strength), 0);

/** The shop wakes from the pressed domain outward. */
export function awake(t: number, place: Place, from: Place): number {
  const wait = Math.hypot(place.x - from.x, place.y - from.y) / 1500;
  return smooth(between(t, 0.25 + wait, 0.75 + wait));
}

/** A resting mark's opacity: asleep, awake, and stepped back. */
export const restingAt = (asleep: number, full: number, wake: number, back: number, stepped = 0.32): number => mix(asleep, full, wake) * mix(1, stepped, back);
