import type { ChangedIn, DoneWhen, MustNot, OpenedTicket, PlaceOf, TicketFile, TicketPlace } from '@/shared/contract/tickets';

/** One place that may change and the files that did; `files` is null where Git could not say. */
export interface SetPlace {
  place: TicketPlace;
  files: TicketFile[] | null;
}

export type Condition = { text: string; result: 'open' | 'met' | 'said-met' | 'not-met' | 'not-checked'; how: string | null; by: string | null };

/** A ticket's two halves line by line: what was set, and what stands opposite it. */
export interface TicketLines {
  places: SetPlace[];
  /** Places added at one moment for one reason. */
  widened: { widenedAt: string; by: string | null; why: string; places: SetPlace[] }[];
  outside: { place: PlaceOf; files: TicketFile[] }[];
  mustNot: MustNot[];
  conditions: Condition[];
  /** When the agent last wrote a result; `null` before the first. */
  resultsAt: string | null;
}

export const placeKey = (place: TicketPlace | PlaceOf): string =>
  place.kind === 'path' ? `path ${place.path}` : place.kind === 'folder' ? `folder ${place.folder}` : place.kind === 'module-of' ? `module ${place.note} ${place.folder}` : `concept ${place.concept}`;

/** A bare "done" is told apart from one that says how it was seen. */
function resultOf({ met, how, checkedAt }: DoneWhen): Condition['result'] {
  if (checkedAt === null) return 'open';
  return met === 'met' && how === null ? 'said-met' : met;
}

const isOutside = (of: ChangedIn): of is Extract<ChangedIn, { kind: 'outside' }> => of.kind === 'outside';

/** O(places). */
export function ticketLines({ mayChange, widened, mustNot, doneWhen, changes }: OpenedTicket): TicketLines {
  const places = changes.kind === 'read' ? changes.places : null;
  const inScope = new Map(places?.flatMap(({ of, files }) => (isOutside(of) ? [] : [[placeKey(of.place), { place: of.place, files }] as const])));
  const stood = new Set<string>();
  // A place named twice stands once, where it was named first, so that no file is drawn twice.
  const setPlaces = (set: readonly TicketPlace[]): SetPlace[] =>
    set.flatMap((place) => {
      const key = placeKey(place);
      if (stood.has(key)) return [];
      stood.add(key);
      return [{ place, files: places && (inScope.get(key)?.files ?? []) }];
    });
  const atStart = setPlaces(mayChange);
  const later = widened.map((added) => ({ ...added, places: setPlaces(added.places) })).filter((added) => added.places.length > 0);
  // Every changed file has a line, also under a place that is told among the changes alone.
  const toldAlone = [...inScope].flatMap(([key, each]) => (stood.has(key) ? [] : [each]));
  return {
    places: [...atStart, ...toldAlone],
    widened: later,
    outside: places?.flatMap(({ of, files }) => (isOutside(of) ? [{ place: of.place, files }] : [])) ?? [],
    mustNot,
    conditions: doneWhen.map((condition) => ({ text: condition.text, how: condition.how, by: condition.by, result: resultOf(condition) })),
    resultsAt: doneWhen.flatMap(({ checkedAt }) => checkedAt ?? []).toSorted().at(-1) ?? null,
  };
}
