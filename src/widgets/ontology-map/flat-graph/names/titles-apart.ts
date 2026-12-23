import type { DialProject } from "../../dial/dial-shapes";
import type { NameAdmission, NameInput, PlacedName } from "./placed-name";
import { OFF_MARK_COUNT, blockOnSide, domainBlock, domainReachLine, projectLines, projectPlace, projectPlacesOffMark, TITLE_SIDES, type TitleSide } from "./titles";

/** Where the titles of one zoom step may stand, each asked across the whole step. */
export interface TitleRoom {
  /** Whether `lines` of `id`, and the leader that ties them to it, stand clear of every other concept's disc. */
  offDiscs(id: string, lines: readonly PlacedName[]): boolean;
  /** The other titles held now that `lines` of `id` would print over. */
  meets(id: string, lines: readonly PlacedName[]): ReadonlySet<string>;
  /** Holds `lines` as `id`'s title, in place of what it held before. */
  hold(id: string, lines: readonly PlacedName[]): void;
  /** Whether a lit line runs through `lines` of `id`. */
  crossed(id: string, lines: readonly PlacedName[]): boolean;
  /** The zoom step `steps` closer than this one. */
  closer(steps: number): CloserStep;
}

/** What a closer zoom step draws round a title. */
export interface CloserStep {
  /** The marks as they draw there. */
  input: NameInput;
  offDiscs(id: string, lines: readonly PlacedName[]): boolean;
  /** Whether no other concept's disc stands within reach of `id`'s title on any of these sides: then none does at any closer step. */
  alone(id: string, sides: readonly PlacedName[][]): boolean;
}

export interface StandingTitles {
  blocks: PlacedName[][];
  sides: Map<string, number>;
}

/** A place a title may take: a side of its disc, by its index in `TITLE_SIDES`, or past those one off its disc. */
interface Title {
  /** The places it tries, in order. */
  tries: readonly number[];
  /** The lines it must show at `place`. */
  at(place: number): PlacedName[];
  /** Its lines with the caption that gives way to every name, null for a place or a title without one. */
  captioned(place: number): PlacedName[] | null;
}

const OFF_MARK_PLACES = Array.from({ length: OFF_MARK_COUNT }, (_, i) => TITLE_SIDES.length + i);
/** Past this many steps closer every mark stands clear of the titles beside it. */
const CLOSER_STEPS = 32;
const sideOf = (place: number): TitleSide => TITLE_SIDES[place]!;
const DOMAIN_TRIES = (["below", "above", "right", "left"] as const).map((side) => TITLE_SIDES.indexOf(side));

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
  };
}

function domainTitle(input: NameInput, domainId: string): Title {
  const { layout, tokens: t } = input;
  const focused = input.focusId === domainId;
  const block = domainBlock(input, domainId, domainReachLine(input, domainId), layout.compactTitles && !focused);
  const shown = focused ? block : block.slice(0, 1);
  return {
    tries: DOMAIN_TRIES,
    at: (place) => blockOnSide(shown, sideOf(place), input.discRadius(domainId), t.nameGapPx, t.namePadPx),
    captioned: (place) => (sideOf(place) === "below" && block.length > shown.length ? block : null),
  };
}

/**
 * The titles of a folder of several projects, where every mark is an obstacle to every name but its
 * own: a name that finds no side is left out, and its mark stays. A project's name tries the clear
 * places near its disc too, tied to it by a leader, since a project without a name leaves its domains unread. The focused title always stands and
 * chooses first, then the ones the lit picture names, the ones `before` showed, on the side they had
 * there, the projects and the domains. A project's caption goes down with its name where there is
 * room and goes again before a domain's name would; a domain's caption goes down last. `ceiling`
 * bounds the names a step may add, as it does for capabilities, so a zoom never shows a name, drops
 * it and shows it again; nor does a title nobody asked for show before it can stay (`stays`).
 * O(titles × sides × marks and titles near each).
 */
export function standTitlesApart(input: NameInput, room: TitleRoom, before: NameAdmission | null, ceiling: ReadonlySet<string> | null): StandingTitles {
  const { model, layout } = input;
  const projects = new Map(model.projects.filter((project) => project.label && layout.positions.has(project.id)).map((project) => [project.id, project]));
  const titleOf = (at: NameInput, id: string): Title => (projects.has(id) ? projectTitle(at, projects.get(id)!) : domainTitle(at, id));
  const titles = new Map([...projects.keys(), ...layout.clusters.map(({ domainId }) => domainId)].map((id) => [id, titleOf(input, id)]));
  const standing = new Map<string, { place: number; lines: PlacedName[] }>();
  const tried = new Set<string>();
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
  /**
   * Whether `id` has a side clear of every disc at each closer step. A name keeps its size in px, so
   * as the map grows it draws in towards its own mark, and may run onto a mark that stands beside it.
   */
  const stays = (id: string): boolean => {
    for (let steps = 1; steps <= CLOSER_STEPS; steps += 1) {
      const there = room.closer(steps);
      const title = titleOf(there.input, id);
      if (there.alone(id, DOMAIN_TRIES.map((place) => title.at(place)))) return true;
      if (!title.tries.some((place) => there.offDiscs(id, title.at(place)))) return false;
    }
    return true;
  };
  /** The lines `id` shows at `place` clear of every disc: its name, or its caption too where a name over a caption stands farther out. */
  const clearAt = (id: string, place: number): PlacedName[] | null => {
    const title = titles.get(id)!;
    const bare = title.at(place);
    if (room.offDiscs(id, bare)) return bare;
    const lines = title.captioned(place);
    return lines && room.offDiscs(id, lines) ? lines : null;
  };
  /** Leaves `id` where `before` had it, if nothing has come in its way there. */
  const stayPut = (id: string) => {
    const place = before?.ids.has(id) && !tried.has(id) && titles.has(id) ? before.sides.get(id) : undefined;
    const lines = place === undefined ? null : clearAt(id, place);
    if (!lines || room.meets(id, lines).size > 0 || room.crossed(id, lines)) return;
    tried.add(id);
    set(id, place!, lines);
  };
  const stand = (id: string) => {
    const title = titles.get(id);
    if (!title || tried.has(id)) return;
    tried.add(id);
    const kept = before?.ids.has(id) ? before.sides.get(id) : undefined;
    const order = kept === undefined ? title.tries : [kept, ...title.tries.filter((place) => place !== kept)];
    const offDiscs: { place: number; lines: PlacedName[] }[] = [];
    let chosen: { place: number; lines: PlacedName[] } | undefined;
    for (const place of order) {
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
    else if (id === input.focusId) set(id, title.tries[0]!, backed(title.at(title.tries[0]!)));
    else offDiscs.some(({ place, lines }) => pushesCaptions(id, place, lines));
  };
  if (input.focusId !== null) {
    stand(input.focusId);
    caption(input.focusId);
  }
  const mayShow = [...titles.keys()].filter((id) => !ceiling || ceiling.has(id));
  const [ofProjects, ofDomains] = [mayShow.filter((id) => projects.has(id)), mayShow.filter((id) => !projects.has(id))];
  const each = (act: (id: string) => void, wanted: (id: string) => boolean) => {
    for (const ids of [ofProjects, ofDomains]) for (const id of ids) if (!tried.has(id) && wanted(id)) act(id);
  };
  each(stand, (id) => input.named.has(id));
  // The names shown before stay ahead of any that must change sides, and those ahead of any new one.
  each(stayPut, () => true);
  each(stand, (id) => before?.ids.has(id) === true);
  each(stand, stays);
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
