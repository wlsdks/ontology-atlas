import { useSyncExternalStore } from 'react';

import { parseStoredJson, readStoredText, removeStoredText, writeStoredText } from '@/shared/lib/preferences/preference-storage/browser-storage';
import { definePreference } from '@/shared/lib/preferences/preference-storage/define-preference';
import { onOffPreference } from '@/shared/lib/preferences/preference-storage/on-off-preference';
import { notifyPreferenceChange, subscribeToPreferenceChange } from '@/shared/lib/preferences/preference-storage/preference-change-event';
import { createStoredSnapshot } from '@/shared/lib/preferences/preference-storage/stored-snapshot';

import type { MoruSize } from './body';
import type { KeptPlace, MoruPlace } from './kept-place';

export const MORU_PLACE_KEY = { map: 'atlas.moru.place', page: 'atlas.moru.place-on-pages' } as const satisfies Record<MoruPlace, string>;

const SIZE_OF = { small: 32, medium: 64, large: 128 } as const satisfies Record<string, MoruSize>;
export type MoruSizeName = keyof typeof SIZE_OF;
export const MORU_SIZE_NAMES = ['small', 'medium', 'large'] as const satisfies readonly MoruSizeName[];

export const moruSizePreference = definePreference<MoruSizeName>({ key: 'atlas.moru.size', values: MORU_SIZE_NAMES, fallback: 'medium' });
export const moruSizeOf = (name: MoruSizeName): MoruSize => SIZE_OF[name];

/** Whether he is on the screen at all; off, the toolbar keeps his face. */
export const moruShownPreference = onOffPreference('atlas.moru.shown', true);
export const moruRestMovesPreference = onOffPreference('atlas.moru.rest-moves', true);
export const moruFirstHideSaid = onOffPreference('atlas.moru.first-hide-said', false);

const isDistance = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** Where he first stood until 2026-12-26, at the foot of the navigation rail: nobody chose it. */
const OLD_FIRST_PLACE = { fromSide: 32, fromEnd: 84 };

/** A place edited by hand or written by another version reads as never kept. */
export function parseKeptPlace(raw: string | null): KeptPlace | null {
  const value = raw === null ? undefined : (parseStoredJson(raw) as Partial<KeptPlace> | null | undefined);
  if (!value || typeof value !== 'object') return null;
  const { side, fromSide, end, fromEnd } = value;
  if ((side !== 'left' && side !== 'right') || (end !== 'top' && end !== 'bottom')) return null;
  if (!isDistance(fromSide) || !isDistance(fromEnd)) return null;
  const isOldFirstPlace = side === 'left' && fromSide === OLD_FIRST_PLACE.fromSide && end === 'bottom' && fromEnd === OLD_FIRST_PLACE.fromEnd;
  return isOldFirstPlace ? null : { side, fromSide, end, fromEnd };
}

const readerOf = (key: string) => createStoredSnapshot<KeptPlace | null>(key, null, () => parseKeptPlace(readStoredText(key)));
const readKeptPlace = { map: readerOf(MORU_PLACE_KEY.map), page: readerOf(MORU_PLACE_KEY.page) } as const satisfies Record<MoruPlace, () => KeptPlace | null>;

/** Null is the first place. */
export function writeKeptPlace(on: MoruPlace, place: KeptPlace | null): void {
  if (place === null) removeStoredText(MORU_PLACE_KEY[on]);
  else writeStoredText(MORU_PLACE_KEY[on], JSON.stringify(place));
  notifyPreferenceChange();
}

export const useKeptPlace = (on: MoruPlace): KeptPlace | null => useSyncExternalStore(subscribeToPreferenceChange, readKeptPlace[on], () => null);
