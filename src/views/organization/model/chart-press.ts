import type { ChartHold, OrganizationChart } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { roomsInReadingOrder, type ChartFloor, type ChartRoom } from './chart-rooms';

/** What the person pressed on the chart. A holding is the document held, wherever its mark is. */
export type ChartPress =
  | { kind: 'seat'; slug: string }
  | { kind: 'holding'; slug: string }
  | { kind: 'goal'; slug: string }
  | { kind: 'room'; slug: string };

/** Where a line ends: a holding's mark on a seat or unit when it is drawn there, else the seat or unit. */
export interface ChartAnchor {
  place: string;
  holding: { slug: string; hold: ChartHold } | null;
}

export interface ChartLine {
  key: string;
  from: ChartAnchor;
  to: ChartAnchor;
  /** `tension`: the two are said to hold the same thing; `pastDue`: a promise past due, to whom. */
  tone: 'tension' | 'pastDue';
}

/** How a goal press marks a seat or a unit. */
export interface ChartStanceMark {
  stance: 'wants' | 'opposes' | 'wantsPulling';
  /** Only others said it of that unit or seat. */
  secondhand: boolean;
}

/** What a press lights: everything else is dimmed. Nothing is dimmed and nothing is a line at rest. */
export interface ChartLight {
  press: ChartPress;
  /** Seats, units, goals and held documents that stay bright. */
  lit: ReadonlySet<string>;
  /** For a holding: how each seat or unit is said to hold it. */
  holders: ReadonlyMap<string, 'standing' | 'paperOnly'>;
  /** For a goal: each seat or unit's stance. */
  stances: ReadonlyMap<string, ChartStanceMark>;
  lines: readonly ChartLine[];
}

export const samePress = (left: ChartPress | null, right: ChartPress | null) =>
  left !== null && right !== null && left.kind === right.kind && left.slug === right.slug;

/** A second press of the same thing returns to rest. */
export function nextPress(current: ChartPress | null, pressed: ChartPress): ChartPress | null {
  return samePress(current, pressed) ? null : pressed;
}

function placesOf(chart: Pick<OrganizationChart, 'units' | 'seats'>) {
  return [...chart.units, ...chart.seats];
}

function seatLight(chart: OrganizationChart, slug: string): Omit<ChartLight, 'press'> {
  const seat = chart.seats.find((candidate) => candidate.slug === slug);
  const lit = new Set<string>([slug]);
  const holders = new Map<string, 'standing' | 'paperOnly'>();
  const lines: ChartLine[] = [];
  for (const holding of seat?.holds ?? []) {
    lit.add(holding.slug);
    for (const paper of holding.paperOnly) {
      lit.add(paper.slug);
      holders.set(paper.slug, 'paperOnly');
    }
    if (!holding.differs) continue;
    for (const other of holding.others) {
      lit.add(other.slug);
      const mark = { slug: holding.slug, hold: holding.hold };
      lines.push({
        key: `tension:${holding.slug}:${holding.hold}:${other.slug}`,
        from: { place: slug, holding: mark },
        to: { place: other.slug, holding: mark },
        tone: 'tension',
      });
    }
  }
  for (const promise of seat?.promises ?? []) {
    if (!promise.pastDue || !promise.to) continue;
    lit.add(promise.to.slug);
    lines.push({
      key: `pastDue:${promise.slug}`,
      from: { place: slug, holding: null },
      to: { place: promise.to.slug, holding: null },
      tone: 'pastDue',
    });
  }
  for (const goal of chart.goals) {
    if ([...goal.wantedBy, ...goal.opposedBy].some((stance) => stance.who.slug === slug)) lit.add(goal.slug);
  }
  return { lit, holders, stances: new Map(), lines };
}

function holdingLight(chart: OrganizationChart, slug: string): Omit<ChartLight, 'press'> {
  const lit = new Set<string>([slug]);
  const holders = new Map<string, 'standing' | 'paperOnly'>();
  const paper = (ref: { slug: string }) => {
    if (!holders.has(ref.slug)) holders.set(ref.slug, 'paperOnly');
    lit.add(ref.slug);
  };
  for (const place of placesOf(chart)) {
    for (const holding of place.holds) {
      if (holding.slug !== slug) continue;
      holders.set(place.slug, 'standing');
      lit.add(place.slug);
      holding.paperOnly.forEach(paper);
    }
  }
  for (const holding of chart.heldByNoOne) if (holding.slug === slug) holding.paperOnly.forEach(paper);
  return { lit, holders, stances: new Map(), lines: [] };
}

function goalLight(chart: OrganizationChart, slug: string): Omit<ChartLight, 'press'> {
  const goal = chart.goals.find((candidate) => candidate.slug === slug);
  const lit = new Set<string>([slug]);
  const stances = new Map<string, ChartStanceMark>();
  for (const stance of goal?.wantedBy ?? []) stances.set(stance.who.slug, { stance: 'wants', secondhand: stance.secondhandOnly });
  for (const stance of goal?.opposedBy ?? []) stances.set(stance.who.slug, { stance: 'opposes', secondhand: stance.secondhandOnly });
  // Goals that pull against this one, whichever side wrote the pull.
  const pulling = chart.goals.filter((other) =>
    other.slug !== slug
    && (goal?.pullsAgainst.some((ref) => ref.slug === other.slug) || other.pullsAgainst.some((ref) => ref.slug === slug)));
  for (const other of pulling) {
    lit.add(other.slug);
    for (const stance of other.wantedBy) {
      if (!stances.has(stance.who.slug)) stances.set(stance.who.slug, { stance: 'wantsPulling', secondhand: stance.secondhandOnly });
    }
  }
  for (const place of stances.keys()) lit.add(place);
  return { lit, holders: new Map(), stances, lines: [] };
}

function roomLight(floor: ChartFloor, slug: string): Omit<ChartLight, 'press'> {
  const room = roomsInReadingOrder(floor.rooms).find((candidate) => candidate.unit.slug === slug);
  const lit = new Set<string>([slug]);
  const walk = (inner: ChartRoom) => {
    lit.add(inner.unit.slug);
    for (const seat of inner.seats) lit.add(seat.slug);
    inner.rooms.forEach(walk);
  };
  if (room) walk(room);
  return { lit, holders: new Map(), stances: new Map(), lines: [] };
}

/** What `press` lights on `chart`, and the lines it draws; `null` at rest. */
export function chartLight(chart: OrganizationChart, floor: ChartFloor, press: ChartPress | null): ChartLight | null {
  if (!press) return null;
  const light = press.kind === 'seat'
    ? seatLight(chart, press.slug)
    : press.kind === 'holding'
      ? holdingLight(chart, press.slug)
      : press.kind === 'goal'
        ? goalLight(chart, press.slug)
        : roomLight(floor, press.slug);
  return { press, ...light };
}

/** A thing stays bright at rest, and under a press when the press lights it. */
export const isLit = (light: ChartLight | null, slug: string) => light === null || light.lit.has(slug);
