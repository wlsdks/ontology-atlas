import type { OrganizationSearch } from '@/shared/lib/navigation/screen-searches';
import type { OrganizationOverview } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** The three positions of the page header's switch. */
export type OrganizationView = 'list' | 'chart' | 'meeting';

/**
 * The view a folder opens on when nothing names one: the list, which is ordered by its work, when it
 * holds a work; else the org chart when it holds a unit or a seat to draw; else the list.
 */
export function landingView(overview: Pick<OrganizationOverview, 'documents' | 'workBands'> | null): OrganizationView {
  const hasPlaces = overview?.documents.some((document) => document.type === 'unit' || document.type === 'role');
  return hasPlaces && overview?.workBands.length === 0 ? 'chart' : 'list';
}

/**
 * The view the address names. An address the person never switched names none: a `room` from an
 * address written before the switch existed opens Before a meeting, and otherwise the folder opens
 * on `leftOn`, the view it was left on, which the menu's plain address returns to, else on `landing`.
 */
export function viewOfAddress(search: Pick<OrganizationSearch, 'view' | 'room'>, landing: OrganizationView, leftOn: OrganizationView | null = null): OrganizationView {
  if (search.view) return search.view;
  if (search.room !== undefined) return 'meeting';
  return leftOn ?? landing;
}

/**
 * The address for `view`. The room is written only with Before a meeting; leaving it takes the room
 * out of the address, and the page keeps it to reopen with.
 */
export function addressOfView(
  previous: OrganizationSearch,
  view: OrganizationView,
  room: string,
): OrganizationSearch {
  return { ...previous, view, room: view === 'meeting' ? room : undefined };
}
