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
const sideOf = (place: number): TitleSide => TITLE_SIDES[place]!;
const DOMAIN_TRIES = (["below", "above", "right", "left"] as const).map((side) => TITLE_SIDES.indexOf(side));

/**
 * The titles of a folder of several projects, where every mark is an obstacle to every name but its
 * own: a name that finds no side is left out, and its mark stays. A project's name tries the clear
 * places near its disc too, tied to it by a leader, since a project without a name leaves its domains unread. The focused title always stands and
 * chooses first, then the ones the lit picture names, the ones `before` showed, on the side they had
 * there, the projects and the domains. A project's caption goes down with its name where there is
 * room and goes again before a domain's name would; a domain's caption goes down last. `ceiling`
 * bounds the names a step may add, as it does for capabilities, so a zoom never shows a name, drops
 * it and shows it again. O(titles × sides × marks and titles near each).
 */
export function standTitlesApart(input: NameInput, room: TitleRoom, before: NameAdmission | null, ceiling: ReadonlySet<string> | null): StandingTitles {
  const { model, layout, tokens: t } = input;
  const titles = new Map<string, Title>();
  for (const project of model.projects) {
    if (!project.label || !layout.positions.has(project.id)) continue;
    const first = TITLE_SIDES.indexOf(projectPlace(input, project.id));
    let offMark: PlacedName[][] | undefined;
    titles.set(project.id, {
      tries: [first, ...TITLE_SIDES.map((_, place) => place).filter((place) => place !== first), ...OFF_MARK_PLACES],
      at: (place) => (place < TITLE_SIDES.length ? projectLines(input, project, sideOf(place), false) : (offMark ??= projectPlacesOffMark(input, project))[place - TITLE_SIDES.length]!),
      captioned: (place) => {
        const lines = place < TITLE_SIDES.length ? projectLines(input, project, sideOf(place)) : [];
        return lines.length > 1 ? lines : null;
      },
    });
  }
  for (const { domainId } of layout.clusters) {
    const focused = input.focusId === domainId;
    const block = domainBlock(input, domainId, domainReachLine(input, domainId), layout.compactTitles && !focused);
    const shown = focused ? block : block.slice(0, 1);
    titles.set(domainId, {
      tries: DOMAIN_TRIES,
      at: (place) => blockOnSide(shown, sideOf(place), input.discRadius(domainId), t.nameGapPx, t.namePadPx),
      captioned: (place) => (sideOf(place) === "below" && block.length > shown.length ? block : null),
    });
  }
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
  const stand = (id: string) => {
    const title = titles.get(id);
    if (!title || tried.has(id)) return;
    tried.add(id);
    const kept = before?.ids.has(id) ? before.sides.get(id) : undefined;
    const order = kept === undefined ? title.tries : [kept, ...title.tries.filter((place) => place !== kept)];
    // Above a caption a name stands farther out, clear of a mark that its place without one meets.
    const offDiscs: { place: number; lines: PlacedName[] }[] = [];
    let chosen: { place: number; lines: PlacedName[] } | undefined;
    for (const place of order) {
      const bare = title.at(place);
      const lines = room.offDiscs(id, bare) ? bare : title.captioned(place);
      if (!lines || (lines !== bare && !room.offDiscs(id, lines))) continue;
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
  const projects = new Set(model.projects.map(({ id }) => id));
  const rounds = [(id: string) => input.named.has(id), (id: string) => before?.ids.has(id) === true, () => true];
  for (const wanted of rounds) for (const id of mayShow) if (projects.has(id) && wanted(id)) stand(id);
  for (const id of mayShow) if (projects.has(id)) caption(id);
  for (const wanted of rounds) for (const id of mayShow) if (!projects.has(id) && wanted(id)) stand(id);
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
