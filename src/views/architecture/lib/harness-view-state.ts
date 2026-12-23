import { RETIRED_SETUP_VIEW, type HARNESS_VIEWS, type HarnessSearch } from '@/shared/lib/navigation/screen-searches';

export type HarnessView = (typeof HARNESS_VIEWS)[number];

export type { HarnessSearch } from '@/shared/lib/navigation/screen-searches';

/**
 * Where a plain address arrives when Improve is drawn: the tab where the person decides. Making
 * Context the arrival reverses that choice (`docs/specs/2026-12-11-harness-four-tabs.md`, Risk 3).
 */
const ARRIVAL_VIEW: HarnessView = 'improve';

/** Where every address lands that names no view this page can draw. */
const FALLBACK_VIEW: HarnessView = 'context';

/** Keys only a retired blueprint link wrote; an address carrying one came for the files, not Improve. */
const RETIRED_KEYS = ['role', 'stage'] as const;

export interface ImproveAvailability {
  /** Improve's tab is drawn: the app with a connected repository. */
  drawn: boolean;
  /** No check has ended, or the last one read nothing, so it has nothing to show on arrival. */
  empty: boolean;
}

/**
 * The view to show. A named view stands unless it is Improve without its tab, or Conflicts without
 * a connected repository, which `improve.drawn` also says; with one, Conflicts explains why its tab
 * is missing. A plain address arrives on Improve when it is drawn and a check has read something
 * (decision 5172ef7d), and on Context otherwise, also until a first check has ended. The
 * retired Setup view, which the route sends to Agent setup first, names no view here. `leftOn`, the
 * tab a person chose earlier in this run, answers a plain address before the arrival rule does.
 */
export function resolveAddressView(search: HarnessSearch, improve: ImproveAvailability, leftOn?: HarnessView): HarnessView {
  if (search.view === undefined && leftOn !== undefined && !RETIRED_KEYS.some((key) => Object.hasOwn(search, key))) {
    return resolveAddressView({ view: leftOn }, improve);
  }
  if (search.view === 'improve' || search.view === 'conflicts') return improve.drawn ? search.view : FALLBACK_VIEW;
  if (search.view !== undefined && search.view !== RETIRED_SETUP_VIEW) return search.view;
  if (RETIRED_KEYS.some((key) => Object.hasOwn(search, key))) return FALLBACK_VIEW;
  return improve.drawn && !improve.empty ? ARRIVAL_VIEW : FALLBACK_VIEW;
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
