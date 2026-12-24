import type { ComponentType } from 'react';

import type { ObservedRunsStore } from '@/shared/lib/agent-runs/observed-runs';
import type { OnOffPreference } from '@/shared/lib/preferences/preference-storage/on-off-preference';
import type { SettingsCatalogEntry, SettingsSectionId } from '@/shared/lib/settings/settings-entry';

/** What Settings finds a feature's row by. Its id and words start with the feature's, so no two features share one. */
interface FeatureRow<Id extends string> extends Pick<SettingsCatalogEntry, 'available'> {
  readonly id: `${Id}.${string}`;
  readonly labelKey: `${Id}.${string}`;
  readonly keywordsKey?: `${Id}.${string}`;
}

/** A plain switch: Settings draws it, marks it as changed, names its values and resets it from this alone. */
export interface OnOffRow<Id extends string = string> extends FeatureRow<Id> {
  readonly captionKey?: `${Id}.${string}`;
  readonly onOff: OnOffPreference;
}

/** A row the feature draws in its `group`. */
type OwnRow<Id extends string> = FeatureRow<Id> & Pick<SettingsCatalogEntry, 'preference' | 'valueName'>;

/**
 * What the app reads of a feature that stands in one folder: `src/features/<folder>/feature.ts` exports one,
 * and `src/features/listed/list.ts` names it. A place no listed feature needs is not here.
 */
export interface Feature<Id extends string = string> {
  /** Its export name in the list, its message namespace, and `atlas.feature.<id>.`, the start of its stored keys. */
  readonly id: Id;
  /**
   * Mounted once by the app shell, on every screen. `runs` is no seat for the next store: a feature that needs another
   * imports it from `shared/lib`, as the notices do `chatWaits`, and its owner writes there.
   */
  readonly shell?: ComponentType<{ runs: ObservedRunsStore }>;
  /** Rows at the end of one settings section, drawn by Settings, or by a `group` that draws each under its id. */
  readonly settings?: { readonly section: SettingsSectionId } & (
    | { readonly rows: readonly OnOffRow<Id>[]; readonly group?: undefined }
    | { readonly rows: readonly (OnOffRow<Id> | OwnRow<Id>)[]; readonly group: ComponentType }
  );
}

/** Keeps the id's literal type, so a row may name only the feature's own words. */
export function defineFeature<const Id extends string>(feature: Feature<NoInfer<Id>> & { readonly id: Id }): Feature<Id> {
  return feature;
}
