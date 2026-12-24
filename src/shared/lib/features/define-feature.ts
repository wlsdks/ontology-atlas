import type { ComponentType } from 'react';

import type { workRuns } from '@/features/work-run';
import type { SettingsSectionId } from '@/widgets/app-settings-menu';

/**
 * What the app reads of a feature that stands in one folder: `src/features/<folder>/feature.ts` exports one,
 * and `src/features/listed/list.ts` names it. A place no listed feature needs is not here.
 */
export interface Feature<Id extends string = string> {
  /** Its export name in the list, its message namespace, and `atlas.feature.<id>.`, the start of its stored keys. */
  readonly id: Id;
  /** Mounted once by the app shell, on every screen. */
  readonly shell?: ComponentType<{ runs: typeof workRuns }>;
  /** A group of rows at the end of one settings section. */
  readonly settings?: {
    readonly section: SettingsSectionId;
    /** What the settings search reads. `group` draws each row under its id, with `shared/ui/settings`. */
    readonly rows: readonly { readonly id: string; readonly labelKey: `${Id}.${string}`; readonly keywordsKey?: `${Id}.${string}` }[];
    readonly group: ComponentType;
  };
}

/** Keeps the id's literal type, by which the list refuses a feature under another name. */
export function defineFeature<const Id extends string>(feature: Feature<NoInfer<Id>> & { readonly id: Id }): Feature<Id> {
  return feature;
}
