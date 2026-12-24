import type { DialProject } from "../../dial/dial-shapes";
import type { NameAdmission, NameInput, PlacedName } from "./placed-name";
import { DOMAIN_SPARE_COUNT, OFF_MARK_COUNT, blockOnSide, blockOnSparePlace, domainBlock, domainReachLine, projectLines, projectPlace, projectPlacesOffMark, TITLE_SIDES, type TitleSide } from "./titles";

/** Where the titles of one zoom step may stand, each asked across the whole step. */
export interface TitleRoom {
  /** Whether `lines` of `id`, and the leader that ties them to it, stand clear of every other concept's disc. */
  offDiscs(id: string, lines: readonly PlacedName[]): boolean;
  /** The other titles held now that `lines` of `id` would print over. */
  meets(id: string, lines: readonly PlacedName[]): ReadonlySet<string>;
  /** Holds `lines` as `id`'s title, in place of what it held before. */
  hold(id: string, lines: readonly PlacedName[]): void;
  /** Whether `lines` of `id` stand nearer to its own disc than to any other domain's or project's disc or title. */
  nearestOwn(id: string, lines: readonly PlacedName[]): boolean;
  /** Whether a lit line runs through `lines` of `id`. */
  crossed(id: string, lines: readonly PlacedName[]): boolean;
}

export interface StandingTitles {
  blocks: PlacedName[][];
  sides: Map<string, number>;
}

/** A place a title may take: a side of its disc, by its index in `TITLE_SIDES`, or past those a project's off its disc or a domain's spare one. */
interface Title {
  /** The places it tries, in order. */
  tries: readonly number[];
  /** The lines it must show at `place`. */
  at(place: number): PlacedName[];
  /** Its lines with the caption that gives way to every name, null for a place or a title without one. */
  captioned(place: number): PlacedName[] | null;
  /** The first of `tries`' places that hold only while the name reads as its own mark's. */
  spareFrom: number;
}

const OFF_MARK_PLACES = Array.from({ length: OFF_MARK_COUNT }, (_, i) => TITLE_SIDES.length + i);
const sideOf = (place: number): TitleSide => TITLE_SIDES[place]!;
const DOMAIN_TRIES = (["below", "above", "right", "left"] as const).map((side) => TITLE_SIDES.indexOf(side)).concat(Array.from({ length: DOMAIN_SPARE_COUNT }, (_, i) => TITLE_SIDES.length + i));

function projectTitle(input: NameInput, project: DialProject): Title {
  const first = TITLE_SIDES.indexOf(projectPlace(input, project.id));
  let offMark: PlacedName[][] | undefined;
  return {
    tries: [first, ...TITLE_SIDES.map((_, place) => place).filter((place) => place !== first), ...OFF_MARK_PLACES],
    at: (place) => (place < TITLE_SIDES.length ? projectLines(input, project, sideOf(place), false) : (offMark ??= projectPlacesOffMark(input, project))[place - TITLE_SIDES.length]!),
    captioned: (place) => {
      const lines = place < TITLE_SIDES.length ? projectLines(input, project, sideOf(place)) : [];
      return lines.length > 1 ? lines : null;
    },
    // A project's places off its disc carry a leader, which says whose the name is.
    spareFrom: Infinity,
  };
}

function domainTitle(input: NameInput, domainId: string): Title {
  const { layout, tokens: t } = input;
  const focused = input.focusId === domainId;
  const block = domainBlock(input, domainId, domainReachLine(input, domainId), layout.compactTitles && !focused);
  const shown = focused ? block : block.slice(0, 1);
  return {
    tries: DOMAIN_TRIES,
    at: (place) => (place < TITLE_SIDES.length ? blockOnSide(shown, sideOf(place), input.discRadius(domainId), t.nameGapPx, t.namePadPx) : blockOnSparePlace(shown, place - TITLE_SIDES.length, input.discRadius(domainId), t)),
    spareFrom: TITLE_SIDES.length,
    captioned: (place) => (sideOf(place) === "below" && block.length > shown.length ? block : null),
  };
}

/**
 * The titles of a folder of several projects, where every mark is an obstacle to every name but its
 * own: a name that finds no place is left out, and its mark stays. A project's name tries the clear
 * places near its disc too, tied to it by a leader, since a project without a name leaves its domains
 * unread; a domain's tries its corners and a little farther out, where it still reads as its own. The
 * focused title always stands and chooses first, then the ones the lit picture names, then every
 * project and every domain, of each the ones `before` showed first, on the side they had there. A
 * project's caption goes down with its name where there is room and goes again before a domain's name
 * would; a domain's caption goes down last. `ceiling` bounds the names a step may add, as it does for
 * capabilities, so a zoom never shows a name, drops it and shows it again.
 * O(titles × places × marks and titles near each).
 */
export function standTitlesApart(input: NameInput, room: TitleRoom, before: NameAdmission | null, ceiling: ReadonlySet<string> | null): StandingTitles {
  const { model, layout } = input;
  const projects = new Map(model.projects.filter((project) => project.label && layout.positions.has(project.id)).map((project) => [project.id, project]));
  const titles = new Map<string, Title>([...projects].map(([id, project]) => [id, projectTitle(input, project)]));
  for (const { domainId } of layout.clusters) titles.set(domainId, domainTitle(input, domainId));
  const standing = new Map<string, { place: number; lines: PlacedName[] }>();
  const set = (id: string, place: number, lines: PlacedName[]) => {
    standing.set(id, { place, lines });
    room.hold(id, lines);
  };
  /** Adds `id`'s caption on the side its name stands on, where nothing is in its way. */
  const caption = (id: string) => {
    const now = standing.get(id);
    const lines = now && titles.get(id)!.captioned(now.place);
    if (now && lines && room.offDiscs(id, lines) && room.meets(id, lines).size === 0 && !room.crossed(id, lines)) set(id, now.place, lines);
  };
  /** Whether `lines` of `id` fit once every title they meet gives up its caption; those then do. */
  const pushesCaptions = (id: string, place: number, lines: PlacedName[]): boolean => {
    const met = [...room.meets(id, lines)];
    const back = met.map((of) => ({ of, now: standing.get(of)!, bare: titles.get(of)!.at(standing.get(of)!.place) }));
    if (!back.every(({ of, now, bare }) => of !== input.focusId && now.lines.length > bare.length && room.offDiscs(of, bare))) return false;
    for (const { of, now, bare } of back) set(of, now.place, bare);
    if (room.meets(id, lines).size === 0 && back.every(({ of, bare }) => room.meets(of, bare).size === 0)) {
      set(id, place, lines);
      return true;
    }
    for (const { of, now } of back) set(of, now.place, now.lines);
    return false;
  };
  /** The lines `id` shows at `place` clear of every disc: its name, or its caption too where a name over a caption stands farther out. */
  const clearAt = (id: string, place: number): PlacedName[] | null => {
    const title = titles.get(id)!;
    const bare = title.at(place);
    if (place >= title.spareFrom && !room.nearestOwn(id, bare)) return null;
    if (room.offDiscs(id, bare)) return bare;
    const lines = title.captioned(place);
    return lines && room.offDiscs(id, lines) ? lines : null;
  };
  /** Leaves `id` where `before` had it, if nothing has come in its way there. */
  const stayPut = (id: string) => {
    const place = before?.ids.has(id) && !standing.has(id) && titles.has(id) ? before.sides.get(id) : undefined;
    const lines = place === undefined ? null : clearAt(id, place);
    if (!lines || room.meets(id, lines).size > 0 || room.crossed(id, lines)) return;
    set(id, place!, lines);
  };
  /** Stands `id` on the first of its places that is clear, `spare` ones too unless told not to. */
  const stand = (id: string, spare = true) => {
    const title = titles.get(id);
    if (!title || standing.has(id)) return;
    const kept = before?.ids.has(id) ? before.sides.get(id) : undefined;
    const order = kept === undefined ? title.tries : [kept, ...title.tries.filter((place) => place !== kept)];
    const offDiscs: { place: number; lines: PlacedName[] }[] = [];
    let chosen: { place: number; lines: PlacedName[] } | undefined;
    for (const place of order) {
      if (!spare && place >= title.spareFrom) continue;
      const lines = clearAt(id, place);
      if (!lines) continue;
      offDiscs.push({ place, lines });
      if (room.meets(id, lines).size > 0) continue;
      chosen ??= { place, lines };
      if (room.crossed(id, lines)) continue;
      chosen = { place, lines };
      break;
    }
    if (chosen) set(id, chosen.place, room.crossed(id, chosen.lines) ? backed(chosen.lines) : chosen.lines);
    else if (!spare) return;
    else if (id === input.focusId) set(id, title.tries[0]!, backed(title.at(title.tries[0]!)));
    else offDiscs.some(({ place, lines }) => pushesCaptions(id, place, lines));
  };
  if (input.focusId !== null) {
    stand(input.focusId);
    caption(input.focusId);
  }
  const mayShow = [...titles.keys()].filter((id) => !ceiling || ceiling.has(id));
  const ofProjects = mayShow.filter((id) => projects.has(id));
  for (const id of mayShow) if (input.named.has(id)) stand(id);
  // Every project before any domain. Of each, the names shown before stay ahead of any that must change
  // places, and those ahead of any new one; a spare place is taken only once no side is left to give,
  // so it is measured against every title already on one.
  for (const ids of [ofProjects, mayShow.filter((id) => !projects.has(id))]) {
    for (const id of ids) if ((before?.sides.get(id) ?? Infinity) < titles.get(id)!.spareFrom) stayPut(id);
    for (const id of ids) stayPut(id);
    for (const id of ids) if (before?.ids.has(id)) stand(id);
    for (const id of ids) stand(id, false);
    for (const id of ids) stand(id);
  }
  for (const id of ofProjects) caption(id);
  for (const id of mayShow) if (standing.get(id)?.lines.length === 1) caption(id);
  return {
    blocks: [...standing.values()].map(({ lines }) => lines),
    sides: new Map([...standing].map(([id, { place }]) => [id, place])),
  };
}

/** A line or a mark a title could not avoid passes under its plate. */
function backed(lines: PlacedName[]): PlacedName[] {
  return lines.map((n) => ({ ...n, backed: true }));
}
