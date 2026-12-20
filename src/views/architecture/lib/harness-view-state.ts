import type { HARNESS_VIEWS, HarnessSearch } from '@/shared/lib/navigation/screen-searches';

export type HarnessView = (typeof HARNESS_VIEWS)[number];

export type { HarnessSearch } from '@/shared/lib/navigation/screen-searches';

/**
 * Where a plain address arrives when Improve is drawn: the tab where the person decides. Making
 * Context the arrival reverses that choice (`docs/specs/2026-12-11-harness-four-tabs.md`, Risk 3).
 */
const ARRIVAL_VIEW: HarnessView = 'improve';

/**
 * Where every address lands that names no view this page can draw: Setup while this computer has no
 * agent installed, since nothing else here matters before one is, and Context otherwise. An answer
 * not read yet counts as installed, so a person who has an agent never sees Setup flash first.
 */
function fallbackView(agentInstalled: boolean | null): HarnessView {
  return agentInstalled === false ? 'setup' : 'context';
}

/** Keys only a retired blueprint link wrote; an address carrying one came for the files, not Improve. */
const RETIRED_KEYS = ['role', 'stage'] as const;

export interface ImproveAvailability {
  /** Improve's tab is drawn: the app with a connected repository. */
  drawn: boolean;
  /** Its last check read nothing, so it has nothing to show on arrival. */
  empty: boolean;
}

/**
 * The view to show. A named view stands unless it is Improve without its tab, or Conflicts without
 * a connected repository, which `improve.drawn` also says; with one, Conflicts explains why its tab
 * is missing. A plain address arrives on Improve when it is drawn and has read something, and
 * otherwise on Setup while no agent is installed (`agentInstalled` false) or Context.
 */
export function resolveAddressView(search: HarnessSearch, improve: ImproveAvailability, agentInstalled: boolean | null = null): HarnessView {
  const fallback = fallbackView(agentInstalled);
  if (search.view === 'improve' || search.view === 'conflicts') return improve.drawn ? search.view : fallback;
  if (search.view !== undefined) return search.view;
  if (RETIRED_KEYS.some((key) => Object.hasOwn(search, key))) return fallback;
  return improve.drawn && !improve.empty ? ARRIVAL_VIEW : fallback;
}

/** Setup's own keys, the section an Agents address named; they mean nothing on another view. */
const SETUP_KEYS = ['tab', 'mcp', 'install', 'returnTo'] as const;

/** The query with `view` written, every other key kept but Setup's when leaving it: a pressed tab always names itself. */
export function withHarnessView(search: HarnessSearch, view: HarnessView): HarnessSearch {
  if (view === 'setup') return { ...search, view };
  const rest: HarnessSearch = { ...search };
  for (const key of SETUP_KEYS) delete rest[key];
  return { ...rest, view };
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
