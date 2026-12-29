import { hangulIncludes, hangulStartsWith } from '@/shared/lib/search-match/hangul-match';
import type { SettingId, SettingsSectionId } from '@/shared/lib/settings/settings-entry';

export const SETTINGS_SEARCH_LIMIT = 30;

export interface SettingsSearchItem {
  id: SettingId;
  section: SettingsSectionId;
  label: string;
  keywords: string;
  sectionLabel: string;
  scopeLabel: string;
  /** Whose value it is, where that is narrower than its section's scope, such as one project. */
  ownerName?: string;
  opensLabel?: string;
}

function fold(value: string): string {
  return value.normalize('NFC').toLowerCase();
}

function startsWith(haystack: string, query: string): boolean {
  return fold(haystack).startsWith(query) || hangulStartsWith(haystack, query);
}

function includes(haystack: string, query: string): boolean {
  return fold(haystack).includes(query) || hangulIncludes(haystack, query);
}

function words(haystack: string): string[] {
  return haystack.split(/[\s·,/()-]+/).filter((word) => word !== '');
}

function wordStartsWith(haystack: string, query: string): boolean {
  return words(haystack).some((word) => startsWith(word, query));
}

function hasWord(item: SettingsSearchItem, query: string): boolean {
  return [...words(item.label), ...words(item.keywords)].some((word) => fold(word) === query);
}

function tierOf(item: SettingsSearchItem, query: string): number | null {
  if (hasWord(item, query)) return 0;
  if (startsWith(item.label, query)) return 1;
  if (wordStartsWith(item.label, query)) return 2;
  if (includes(item.label, query)) return 3;
  if (item.keywords && includes(item.keywords, query)) return 4;
  if (includes(item.sectionLabel, query)) return 5;
  return null;
}

/** The catalog holds at most 40 resolved entries, so one linear scan per keystroke is enough. */
export function searchSettings(
  items: readonly SettingsSearchItem[],
  rawQuery: string,
  limit = SETTINGS_SEARCH_LIMIT,
): SettingsSearchItem[] {
  const query = fold(rawQuery.trim());
  if (query === '') return [];
  const tiers: SettingsSearchItem[][] = [[], [], [], [], [], []];
  for (const item of items) {
    const tier = tierOf(item, query);
    if (tier !== null) tiers[tier]!.push(item);
  }
  return tiers.flat().slice(0, limit);
}

/**
 * What the sheet lists: search matches, or with `changedOnly` set the changed settings in catalog
 * order, narrowed by the query when there is one.
 */
export function listSettings(
  items: readonly SettingsSearchItem[],
  query: string,
  changedOnly: ReadonlySet<SettingId> | null,
): SettingsSearchItem[] {
  if (!changedOnly) return searchSettings(items, query);
  const changed = items.filter((item) => changedOnly.has(item.id));
  return query.trim() === '' ? changed : searchSettings(changed, query);
}
