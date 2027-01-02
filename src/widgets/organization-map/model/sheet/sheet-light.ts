import type { OrganizationMapDocument, OrganizationMapDocumentType, OrganizationMapLink } from '../organization-map-input';

export type SheetInk = 'lit' | 'differs' | 'pastDue';
/** What stands at the right end of a lit unit: a warning, or the type of the document that reaches it. */
export type SheetMark = 'differs' | 'pastDue' | OrganizationMapDocumentType;

export interface SheetJoin {
  from: string;
  to: string;
  ink: SheetInk;
}

/** What a press lights: the units it reaches, and the lines between them. Everything else recedes. */
export interface SheetLight {
  /** The unit everything starts from. */
  from: string | null;
  /** It is pressed itself, not a document it holds. */
  isPressed: boolean;
  units: ReadonlyMap<string, SheetMark | null>;
  /** The units the question is about: the division of each keeps its title in full ink. */
  ends: readonly string[];
  /** The units under a pressed one, which are part of it: they keep their ink. */
  under: ReadonlySet<string>;
  joins: readonly SheetJoin[];
}

type Documents = ReadonlyMap<string, OrganizationMapDocument>;

/** The unit a document stands at: itself for a unit. */
export function unitOf(slug: string, documents: Documents): string | null {
  const document = documents.get(slug);
  if (!document) return null;
  return document.type === 'unit' ? document.slug : document.home;
}

/** Where a unit stands on the sheet already says what it is part of. */
const isShownByPlace = (link: OrganizationMapLink) => link.says === 'part_of';

/** A line that warns is drawn last, over the others. */
const warnsLast = (joins: Iterable<SheetJoin>) => [...joins].sort((a, b) => Number(a.ink !== 'lit') - Number(b.ink !== 'lit'));

const NONE: ReadonlySet<string> = new Set();

/** O(units · depth). */
function unitsUnder(unit: string, documents: Documents): ReadonlySet<string> {
  const under = new Set<string>();
  for (const document of documents.values()) {
    const seen = new Set<string>();
    for (let at = document.unit?.parent ?? null; at !== null && !seen.has(at); at = documents.get(at)?.unit?.parent ?? null) {
      if (at === unit) under.add(document.slug);
      seen.add(at);
    }
  }
  return under;
}

const INK_RANK: Record<SheetInk, number> = { lit: 0, pastDue: 1, differs: 2 };

/** What pressing a unit, or one document, reaches: the units its links end at. O(links + units · depth). */
export function lightOfPress(slug: string, documents: Documents, links: readonly OrganizationMapLink[]): SheetLight {
  const pressed = documents.get(slug);
  const from = unitOf(slug, documents);
  const isPressed = pressed?.type === 'unit';
  const isOwn = (other: string) => other === slug || (isPressed && unitOf(other, documents) === slug);
  const units = new Map<string, SheetMark | null>();
  const joins = new Map<string, SheetJoin>();
  const reached = new Map<string, SheetInk>();
  if (from !== null) units.set(from, isPressed || !pressed ? null : pressed.type);
  for (const link of links) {
    const [leaves, arrives] = [isOwn(link.from), isOwn(link.to)];
    if (leaves === arrives || isShownByPlace(link)) continue;
    const other = leaves ? link.to : link.from;
    const unit = unitOf(other, documents);
    if (unit === null || unit === from) continue;
    const ink = link.differs ? 'differs' : documents.get(link.from)?.pastDue || documents.get(link.to)?.pastDue ? 'pastDue' : 'lit';
    const held = reached.get(unit);
    if (held !== undefined && INK_RANK[held] >= INK_RANK[ink]) continue;
    reached.set(unit, ink);
    units.set(unit, ink === 'lit' ? documents.get(other)!.type : ink);
    if (from !== null) joins.set(unit, { from, to: unit, ink });
  }
  return { from, isPressed, units, ends: from === null ? [] : [from], under: isPressed ? unitsUnder(slug, documents) : NONE, joins: warnsLast(joins.values()) };
}

/** What a line of the lists names: the units its answers stand at, joined to the document's own. */
export function lightOfListed(slug: string, sign: 'differs' | 'pastDue', answers: readonly string[], documents: Documents): SheetLight {
  const own = unitOf(slug, documents);
  const at = [...new Set(answers.map((answer) => unitOf(answer, documents)).filter((unit): unit is string => unit !== null))];
  const from = own ?? at[0] ?? null;
  const units = new Map<string, SheetMark | null>([...(from === null ? [] : [from]), ...at].map((unit) => [unit, sign]));
  return { from, isPressed: false, units, ends: from === null ? [] : [from], under: NONE, joins: from === null ? [] : at.filter((unit) => unit !== from).map((to) => ({ from, to, ink: sign })) };
}

/** The unit both ends meet in, where their only way runs from unit to unit along the organization chart; otherwise `null`. */
export function meetingUnit(way: readonly { from: string; to: string; forward: boolean }[], documents: Documents): string | null {
  const between = way.filter((hop) => unitOf(hop.from, documents) !== unitOf(hop.to, documents));
  if (between.length === 0 || !between.every((hop) => documents.get(hop.from)?.type === 'unit' && documents.get(hop.to)?.type === 'unit')) return null;
  return between.findLast((hop) => hop.forward)?.to ?? between[0].from;
}

/** Two ends that meet only in a unit over both: the three units are lit, and nothing joins them. */
export function lightOfMeeting(ends: readonly [string, string], meets: string, documents: Documents): SheetLight {
  const units = ends.flatMap((end) => unitOf(end, documents) ?? []);
  return { from: units[0] ?? null, isPressed: false, units: new Map([...units, meets].map((unit) => [unit, null])), ends: units, under: NONE, joins: [] };
}

/** The answered ways: a line between each two units that follow each other, a step whose accounts differ in its ink. A unit `above` the sheet has no line of its own, so the way runs on past it. O(hops). */
export function lightOfWays(ends: readonly [string, string], ways: readonly (readonly { from: string; to: string; differs: boolean }[])[], documents: Documents, above: readonly string[]): SheetLight {
  const from = unitOf(ends[0], documents);
  const units = new Map<string, SheetMark | null>();
  for (const end of ends) {
    const unit = unitOf(end, documents);
    if (unit !== null) units.set(unit, null);
  }
  const joins = new Map<string, SheetJoin>();
  for (const way of ways) {
    let at = from;
    let differs = false;
    for (const hop of way) {
      const unit = unitOf(hop.to, documents);
      differs ||= hop.differs;
      if (unit === null || unit === at) continue;
      if (!units.has(unit)) units.set(unit, documents.get(hop.to)!.type);
      if (above.includes(unit)) continue;
      if (at !== null) {
        const key = [at, unit].sort().join('\n');
        if (differs || !joins.has(key)) joins.set(key, { from: at, to: unit, ink: differs ? 'differs' : 'lit' });
      }
      at = unit;
      differs = false;
    }
  }
  return { from, isPressed: false, units, ends: ends.flatMap((end) => unitOf(end, documents) ?? []), under: NONE, joins: warnsLast(joins.values()) };
}

/** Each unit's signs at rest, from the documents that stand at it. */
export interface UnitSigns {
  differs: boolean;
  pastDue: boolean;
  /** It holds nothing but seats, so what it does is not known yet. */
  isUnknown: boolean;
}

/** O(documents + links). */
export function unitSigns(documents: Documents, links: readonly OrganizationMapLink[]): ReadonlyMap<string, UnitSigns> {
  const signs = new Map<string, UnitSigns>();
  for (const document of documents.values()) if (document.type === 'unit') signs.set(document.slug, { differs: false, pastDue: false, isUnknown: true });
  for (const document of documents.values()) {
    const unit = document.home === null ? undefined : signs.get(document.home);
    if (!unit) continue;
    if (document.pastDue) unit.pastDue = true;
    if (document.type !== 'role' && document.type !== 'unit') unit.isUnknown = false;
  }
  for (const link of links) {
    if (!link.differs) continue;
    const unit = signs.get(unitOf(link.from, documents) ?? '');
    if (unit) unit.differs = true;
  }
  return signs;
}
