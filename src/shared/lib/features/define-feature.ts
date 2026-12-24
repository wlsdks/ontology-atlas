import type { ComponentType } from 'react';

import type { ObservedRunsStore } from '@/shared/lib/agent-runs/observed-runs';
import type { SettingsSectionId } from '@/shared/lib/settings/settings-entry';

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
  /** A group of rows at the end of one settings section. */
  readonly settings?: {
    readonly section: SettingsSectionId;
    /** What the settings search reads. `group` draws each row under its id, with `shared/ui/settings`. */
    readonly rows: readonly { readonly id: string; readonly labelKey: `${Id}.${string}`; readonly keywordsKey?: `${Id}.${string}` }[];
    readonly group: ComponentType;
  };
}

/** Keeps the id's literal type, so a row may name only the feature's own words. */
export function defineFeature<const Id extends string>(feature: Feature<NoInfer<Id>> & { readonly id: Id }): Feature<Id> {
  return feature;
}
