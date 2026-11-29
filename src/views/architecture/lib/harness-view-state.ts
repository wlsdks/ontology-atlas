import { HARNESS_VIEWS, type HarnessSearch } from '@/shared/lib/navigation/screen-searches';

export type HarnessView = (typeof HARNESS_VIEWS)[number];

export type { HarnessSearch } from '@/shared/lib/navigation/screen-searches';

/** The arrival view, first in the strip, so the tab order is the reading order. */
const DEFAULT_HARNESS_VIEW: HarnessView = HARNESS_VIEWS[0];

/**
 * `?role=` and `?stage=` exist only on the blueprint, so an address carrying one names it even
 * without `?view=`; older deep links depend on this.
 */
export function resolveAddressView(search: HarnessSearch): HarnessView {
  if (search.view) return search.view;
  if (search.role !== undefined || search.stage !== undefined) return 'architecture';
  return DEFAULT_HARNESS_VIEW;
}

/** The query with `view` shown, every other key kept; the arrival view omits `?view=`. */
export function withHarnessView(search: HarnessSearch, view: HarnessView): HarnessSearch {
  return { ...search, view: view === DEFAULT_HARNESS_VIEW ? undefined : view };
}
