import type { OrganizationSearch } from '@/shared/lib/navigation/screen-searches';
import type { OverviewDocument } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** The three positions of the page header's switch. */
export type OrganizationView = 'list' | 'chart' | 'meeting';

/** The folder holds at least one unit or seat, so there is an organization to draw. */
export function hasPlacesToDraw(documents: readonly Pick<OverviewDocument, 'type'>[]): boolean {
  return documents.some((document) => document.type === 'unit' || document.type === 'role');
}

/**
 * The view the address names. An address the person never switched names none: a `room` from an
 * address written before the switch existed opens Before a meeting, and otherwise a folder with a
 * unit or a seat opens on the org chart and one without on the list. `leftOn` is the view the folder
 * was left on, which the menu's plain address returns to.
 */
export function viewOfAddress(search: Pick<OrganizationSearch, 'view' | 'room'>, placesToDraw: boolean, leftOn: OrganizationView | null = null): OrganizationView {
  if (search.view) return search.view;
  if (search.room !== undefined) return 'meeting';
  if (leftOn) return leftOn;
  return placesToDraw ? 'chart' : 'list';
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
