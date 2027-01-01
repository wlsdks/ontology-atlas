import { useCallback, useSyncExternalStore } from 'react';

import type { SettingId } from './settings-entry';

/**
 * What a settings row needs to know about the value it shows: whether it differs from its default,
 * and how to put the default back. The preference module stays the single owner of its key and
 * default; a handle only calls what that module exports.
 */
export interface SettingPreference {
  /** Whether the stored value differs from the default its module declares. */
  isChanged(): boolean;
  /** Writes the module's default back; the module's own change event updates every reader. */
  reset(): void;
  /** Calls `onChange` whenever the value may have changed; returns the unsubscribe. */
  subscribe(onChange: () => void): () => void;
  /** The stored value and its default, for naming them; absent where several fields make one row. */
  value?: { read(): unknown; fallback: unknown };
}

/** The shape `definePreference` returns, so a preference built with it becomes a handle in one call. */
interface DefinedPreference<V> {
  readonly fallback: V;
  read(): V;
  write(value: V): void;
  subscribe(onChange: () => void): () => void;
}

/** A handle over a `definePreference` value: changed when it differs from the declared fallback. */
export function definedSettingPreference<V>(preference: DefinedPreference<V>): SettingPreference {
  return {
    isChanged: () => !Object.is(preference.read(), preference.fallback),
    reset: () => preference.write(preference.fallback),
    subscribe: preference.subscribe,
    value: { read: () => preference.read(), fallback: preference.fallback },
  };
}

/** A handle over a module that exports its read, default, reset and subscription separately. */
export function settingPreference<V>({
  read,
  fallback,
  reset,
  subscribe,
}: {
  read: () => V;
  fallback: V;
  reset: () => void;
  subscribe: (onChange: () => void) => () => void;
}): SettingPreference {
  return {
    isChanged: () => !Object.is(read(), fallback),
    reset,
    subscribe,
    value: { read, fallback },
  };
}

const ALWAYS_DEFAULT = (): boolean => false;
const NO_SUBSCRIPTION = (): (() => void) => () => undefined;

/** Whether the value behind `preference` differs from its default, live; `false` with no handle. */
export function useSettingChanged(preference: SettingPreference | undefined): boolean {
  const subscribe = preference?.subscribe ?? NO_SUBSCRIPTION;
  const getSnapshot = preference?.isChanged ?? ALWAYS_DEFAULT;
  return useSyncExternalStore(subscribe, getSnapshot, ALWAYS_DEFAULT);
}

interface WithPreference {
  id: SettingId;
  preference?: SettingPreference;
  resetsAlone?: true;
}

/** The ids among `entries` whose value differs from its default, in `entries` order. */
export function changedSettingIds(entries: readonly WithPreference[]): SettingId[] {
  return entries.filter((entry) => entry.preference?.isChanged() === true).map((entry) => entry.id);
}

/** Puts every changed entry back to its default but those reset one at a time; returns the ids it reset. */
export function resetChangedSettings(entries: readonly WithPreference[]): SettingId[] {
  const changed = entries.filter((entry) => !entry.resetsAlone && entry.preference?.isChanged() === true);
  for (const entry of changed) entry.preference?.reset();
  return changed.map((entry) => entry.id);
}

const EMPTY: readonly SettingId[] = [];

/**
 * The changed ids among `entries`, live. The snapshot is the joined ids, a string, so an unrelated
 * change event that leaves the set as it was does not render again. `entries` must be stable.
 */
export function useChangedSettingIds(entries: readonly WithPreference[]): readonly SettingId[] {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const stops = entries.flatMap((entry) => (entry.preference ? [entry.preference.subscribe(onChange)] : []));
      return () => {
        for (const stop of stops) stop();
      };
    },
    [entries],
  );
  const getSnapshot = useCallback(() => changedSettingIds(entries).join('\n'), [entries]);
  const joined = useSyncExternalStore(subscribe, getSnapshot, () => '');
  return joined === '' ? EMPTY : joined.split('\n');
}
