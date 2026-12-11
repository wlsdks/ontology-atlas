import { HARNESS_VIEWS, type HarnessSearch } from '@/shared/lib/navigation/screen-searches';

export type HarnessView = (typeof HARNESS_VIEWS)[number];

export type { HarnessSearch } from '@/shared/lib/navigation/screen-searches';

/** The arrival view, first in the strip, so the tab order is the reading order. */
const DEFAULT_HARNESS_VIEW: HarnessView = HARNESS_VIEWS[0];

/** The view the address names, or the arrival view. */
export function resolveAddressView(search: HarnessSearch): HarnessView {
  return search.view ?? DEFAULT_HARNESS_VIEW;
}

/** The query with `view` shown, every other key kept; the arrival view omits `?view=`. */
export function withHarnessView(search: HarnessSearch, view: HarnessView): HarnessSearch {
  return { ...search, view: view === DEFAULT_HARNESS_VIEW ? undefined : view };
}
