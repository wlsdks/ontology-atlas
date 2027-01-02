import { MOTION } from '@/shared/motion/tokens';

import type { OrganizationMapLink } from './organization-map-input';

/** One hop of an answered way, in the way's order: the link it follows runs `from` to `to` when `forward`. */
export interface MapWayHop {
  from: string;
  to: string;
  says: string;
  forward: boolean;
  /** Its standing accounts do not agree. */
  differs: boolean;
}

/**
 * An answer to "the way from one document to another": its two ends, every shortest way (none when
 * nothing joins them within the limit), and the documents nearest each side when there is no way.
 */
export interface MapWays {
  ends: readonly [string, string];
  ways: ReadonlyArray<ReadonlyArray<MapWayHop>>;
  /** With no way: the document nearest each end, kept at full ink beside the ends. */
  nearest?: readonly string[];
}

/**
 * The answered ways as the map draws them: which documents and lines keep full ink, the two ends,
 * and a light that travels every way once from the first end to the other, hop by hop, then rests.
 * Built once per answer; a frame only advances `clock` and reads the rest.
 */
export interface WayLight {
  documents: ReadonlySet<string>;
  /** The first end and the other. */
  ends: readonly [string, string];
  /** Each line on a way, by the first hop (0-based) it is on in any way. */
  linkHop: ReadonlyMap<OrganizationMapLink, number>;
  /** The lines on the ways, in the map's order. */
  links: readonly OrganizationMapLink[];
  /** Per hop index, every distinct pair of documents a light crosses then: `[from, to]` in way order. */
  hopPairs: ReadonlyArray<ReadonlyArray<readonly [string, string]>>;
  hops: number;
  /** Seconds since the answer arrived. */
  clock: number;
}

/** The whole travel takes a settle step per hop, and never longer than the choreography ceiling. */
export function travelSeconds(hops: number): number {
  return Math.min(MOTION.choreography.duration, hops * MOTION.settle.duration);
}
/** After it arrives, the light fades over a slow step, then the loop sleeps. */
export const LIGHT_FADE_SECONDS = MOTION.slow.duration;

const linkKey = (from: string, says: string, to: string) => `${from}\u0000${says}\u0000${to}`;

/** The light for `answer` over the map's `links`. With no way, only the ends and the nearest documents keep their ink. O(links + hops). */
export function wayLightOf(answer: MapWays, links: readonly OrganizationMapLink[]): WayLight {
  const { ways } = answer;
  const byKey = new Map(links.map((link) => [linkKey(link.from, link.says, link.to), link]));
  const documents = new Set<string>([...answer.ends, ...(answer.nearest ?? [])]);
  const linkHop = new Map<OrganizationMapLink, number>();
  const hopPairs: Array<Array<readonly [string, string]>> = [];
  let hops = 0;
  for (const way of ways) {
    hops = Math.max(hops, way.length);
    way.forEach((hop, index) => {
      documents.add(hop.from);
      documents.add(hop.to);
      const link = byKey.get(hop.forward ? linkKey(hop.from, hop.says, hop.to) : linkKey(hop.to, hop.says, hop.from));
      if (link && (linkHop.get(link) ?? Infinity) > index) linkHop.set(link, index);
      const pairs = (hopPairs[index] ??= []);
      if (!pairs.some(([from, to]) => from === hop.from && to === hop.to)) pairs.push([hop.from, hop.to]);
    });
  }
  return {
    documents,
    ends: answer.ends,
    linkHop,
    links: links.filter((link) => linkHop.has(link)),
    hopPairs,
    hops,
    clock: 0,
  };
}

/** Advances the light by `dt` seconds; reduced motion puts it at rest at once. Whether it still moves. */
export function stepWayLight(light: WayLight, dt: number, reducedMotion: boolean): boolean {
  const end = travelSeconds(light.hops) + LIGHT_FADE_SECONDS;
  // With no way there is nothing to travel: the answer is at rest at once.
  light.clock = reducedMotion || light.hops === 0 ? end : Math.min(end, light.clock + dt);
  return light.clock < end;
}

/** How far along the ways the light is, 0 to `hops`, eased in and out over the whole travel. */
export function travelled(light: WayLight): number {
  const total = travelSeconds(light.hops);
  const t = total === 0 ? 1 : Math.min(1, light.clock / total);
  return light.hops * t * t * (3 - 2 * t);
}

/** The light's own strength: 1 while it travels, fading to 0 after it arrives. */
export function lightStrength(light: WayLight): number {
  const after = light.clock - travelSeconds(light.hops);
  return after <= 0 ? 1 : Math.max(0, 1 - after / LIGHT_FADE_SECONDS);
}

/** How lit a line on the ways is: 0 until the light reaches its hop, 1 once it has crossed it. */
export function wayLinkLit(light: WayLight, link: OrganizationMapLink): number {
  const hop = light.linkHop.get(link);
  if (hop === undefined) return 0;
  return Math.max(0, Math.min(1, travelled(light) - hop));
}
