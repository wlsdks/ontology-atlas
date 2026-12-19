import { useCallback, useSyncExternalStore } from 'react';

import { notifyPreferenceChange, subscribeToPreferenceChange } from './preference-storage/preference-change-event';
import { parseStoredJson, readStoredText, removeStoredText, writeStoredJson } from './preference-storage/browser-storage';

/**
 * Which role of an organization folder is the person's own seat, per folder, on this computer:
 * Today then says which promises are theirs to give and to receive. One JSON object keyed by the
 * folder's root path, the way the search-by-meaning choice is kept; an entry that is not a role
 * slug reads as none, and a role's file name may hold a space, as the folder allows. Nothing in the folder changes, so a teammate's copy never inherits it.
 */
const KEY = 'ontology-atlas:organization-seat:v1';

type SeatsByRoot = Readonly<Record<string, string>>;

const NONE: SeatsByRoot = Object.freeze({});
const ROLE_SLUG = /^organization\/roles\/[^/]+$/;

/** The stored seats, keeping only entries that name a role document. */
export function parseSeats(raw: string | null): SeatsByRoot {
  if (!raw) return NONE;
  const parsed = parseStoredJson(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return NONE;
  const seats: Record<string, string> = {};
  for (const [root, slug] of Object.entries(parsed as Record<string, unknown>)) {
    if (typeof slug === 'string' && ROLE_SLUG.test(slug)) seats[root] = slug;
  }
  return seats;
}

/** Parsed once per stored string, so `useOrganizationSeat` hands React the same value until it changes. */
let cached: { raw: string | null; seats: SeatsByRoot } = { raw: null, seats: NONE };

function readSeats(): SeatsByRoot {
  if (typeof window === 'undefined') return NONE;
  const raw = readStoredText(KEY);
  if (raw !== cached.raw) cached = { raw, seats: parseSeats(raw) };
  return cached.seats;
}

/** Keeps `slug` as the seat of the folder at `rootPath`; `null` forgets it. */
export function writeOrganizationSeat(rootPath: string, slug: string | null): void {
  if (typeof window === 'undefined') return;
  const { [rootPath]: _previous, ...others } = readSeats();
  const seats = slug ? { ...others, [rootPath]: slug } : others;
  // Storage blocked: nothing is kept, and Today asks for the seat again.
  if (Object.keys(seats).length === 0) removeStoredText(KEY);
  else writeStoredJson(KEY, seats);
  notifyPreferenceChange();
}

/** The seat kept for the folder at `rootPath`, or `null`. */
export function useOrganizationSeat(rootPath: string | null): string | null {
  const getSnapshot = useCallback(() => (rootPath ? readSeats()[rootPath] ?? null : null), [rootPath]);
  return useSyncExternalStore(subscribeToPreferenceChange, getSnapshot, () => null);
}
