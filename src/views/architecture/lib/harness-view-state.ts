import { RETIRED_SETUP_VIEW, type HARNESS_VIEWS, type HarnessSearch } from '@/shared/lib/navigation/screen-searches';

export type HarnessView = (typeof HARNESS_VIEWS)[number];

export type { HarnessSearch } from '@/shared/lib/navigation/screen-searches';

/** Where a plain address arrives, and every address that names a view this page cannot draw. */
export const ARRIVAL_VIEW: HarnessView = 'start';

/** Keys only a retired blueprint link wrote; an address carrying one came for the files. */
const RETIRED_KEYS = ['role', 'stage'] as const;

/**
 * The view to show. A named view stands unless it reads a connected repository and there is none;
 * with one, Conflicts explains why its tab is missing. `leftOn`, the tab a person chose earlier in
 * this run, answers a plain address before the arrival does. The retired Setup view, which the route
 * sends to Agent setup first, names no view here.
 */
export function resolveAddressView(search: HarnessSearch, hasRepository: boolean, leftOn?: HarnessView): HarnessView {
  const named = search.view === RETIRED_SETUP_VIEW ? undefined : search.view;
  if (named === undefined && RETIRED_KEYS.some((key) => Object.hasOwn(search, key))) return 'context';
  const asked = named ?? leftOn ?? ARRIVAL_VIEW;
  return (asked === 'improve' || asked === 'conflicts') && !hasRepository ? ARRIVAL_VIEW : asked;
}

/** The query with `view` written, every other key kept: a pressed tab always names itself. */
export function withHarnessView(search: HarnessSearch, view: HarnessView): HarnessSearch {
  return { ...search, view };
}

/** The query with the Experiments filter written, or dropped for All; every other key kept. */
export function withHarnessSubject(search: HarnessSearch, subject: string | undefined): HarnessSearch {
  const { subject: _dropped, ...rest } = search;
  return subject === undefined ? rest : { ...rest, subject };
}

/** Where Context's link to a file's records goes: Experiments, filtered to `subject`; every other key kept. */
export function withExperimentsTesting(search: HarnessSearch, subject: string): HarnessSearch {
  return withHarnessSubject(withHarnessView(search, 'experiments'), subject);
}
