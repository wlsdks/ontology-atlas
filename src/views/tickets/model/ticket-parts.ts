import type { ChangedIn, DoneWhen, MustNot, OpenedTicket, PlaceOf, TicketFile, TicketPlace } from '@/shared/contract/tickets';

/** One place that may change and the files that did; `files` is null where Git could not say. */
export interface SetPlace {
  place: TicketPlace;
  files: TicketFile[] | null;
  /** When it was added to the scope and why; `null` of one that was set at the start. */
  added: { widenedAt: string; by: string | null; why: string } | null;
}

/** `changedSince`: the files that changed after it was seen met, 0 where none did or nobody can tell. */
export type Condition = { text: string; result: 'open' | 'met' | 'said-met' | 'not-met' | 'not-checked'; how: string | null; by: string | null; changedSince: number };

/** What a ticket set and what came of it, each fact once. */
export interface TicketParts {
  places: SetPlace[];
  outside: { place: PlaceOf; files: TicketFile[] }[];
  mustNot: MustNot[];
  conditions: Condition[];
}

export const placeKey = (place: TicketPlace | PlaceOf): string =>
  place.kind === 'path' ? `path ${place.path}` : place.kind === 'folder' ? `folder ${place.folder}` : place.kind === 'module-of' ? `module ${place.note} ${place.folder}` : `${place.kind} ${place.concept}`;

/** A bare "done" is told apart from one that says how it was seen. */
export function resultOf({ met, how, checkedAt }: Pick<DoneWhen, 'met' | 'how' | 'checkedAt'>): Condition['result'] {
  if (checkedAt === null) return 'open';
  return met === 'met' && how === null ? 'said-met' : met;
}

const isOutside = (of: ChangedIn): of is Extract<ChangedIn, { kind: 'outside' }> => of.kind === 'outside';

/** O(places). */
export function ticketParts({ mayChange, widened, mustNot, doneWhen, changes }: OpenedTicket): TicketParts {
  const places = changes.kind === 'read' ? changes.places : null;
  const inScope = new Map(places?.flatMap(({ of, files }) => (isOutside(of) ? [] : [[placeKey(of.place), { place: of.place, files }] as const])));
  const stood = new Set<string>();
  // A place named twice stands once, where it was named first, so that no file is counted twice.
  const setPlaces = (set: readonly TicketPlace[], added: SetPlace['added']): SetPlace[] =>
    set.flatMap((place) => {
      const key = placeKey(place);
      if (stood.has(key)) return [];
      stood.add(key);
      return [{ place, files: places && (inScope.get(key)?.files ?? []), added }];
    });
  const set = [...setPlaces(mayChange, null), ...widened.flatMap(({ places: later, widenedAt, by, why }) => setPlaces(later, { widenedAt, by, why }))];
  // Every changed file has a place, also under one that is told among the changes alone.
  const toldAlone = [...inScope].flatMap(([key, each]) => (stood.has(key) ? [] : [{ ...each, added: null }]));
  return {
    places: [...set, ...toldAlone],
    outside: places?.flatMap(({ of, files }) => (isOutside(of) ? [{ place: of.place, files }] : [])) ?? [],
    mustNot,
    conditions: doneWhen.map((condition) => ({ text: condition.text, how: condition.how, by: condition.by, result: resultOf(condition), changedSince: condition.changedSince ?? 0 })),
  };
}

/** Every file of the work that changed, once. */
export const filesOf = ({ changes }: Pick<OpenedTicket, 'changes'>): TicketFile[] => (changes.kind === 'read' ? changes.places.flatMap(({ files }) => files) : []);
