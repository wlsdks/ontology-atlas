import type { MeasureReading, OrganizationMeasure, OrganizationMeasures } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** A measure in the list: its goal, and the key that names it across re-reads (the goal's slug and the measure's name). */
export interface ListedMeasure {
  key: string;
  goal: { slug: string; title: string };
  measure: OrganizationMeasure;
}

export const measureKey = (goalSlug: string, name: string) => `${goalSlug}#${name}`;

/** Every measure in the list's order: by goal as the folder lists them, then as the goal lists its measures. */
export function listedMeasures(measures: OrganizationMeasures): ListedMeasure[] {
  return measures.goals.flatMap((goal) =>
    goal.measures.map((measure) => ({ key: measureKey(goal.slug, measure.name), goal: { slug: goal.slug, title: goal.title }, measure })),
  );
}

/** The measure shown: the one chosen while it still stands, otherwise the first. */
export function shownMeasure(listed: readonly ListedMeasure[], chosen: string | null): ListedMeasure | null {
  return listed.find((entry) => entry.key === chosen) ?? listed[0] ?? null;
}

/** The key an arrow, Home or End moves the selection to, or `null` for any other key. */
export function keyAfterPress(listed: readonly ListedMeasure[], current: string | null, press: string): string | null {
  if (listed.length === 0) return null;
  const at = Math.max(0, listed.findIndex((entry) => entry.key === current));
  const to = press === 'ArrowDown' ? Math.min(listed.length - 1, at + 1)
    : press === 'ArrowUp' ? Math.max(0, at - 1)
      : press === 'Home' ? 0
        : press === 'End' ? listed.length - 1
          : null;
  return to === null ? null : listed[to].key;
}

/** What names one reading across re-reads: its day, value, file and quote, never its place in the list. */
export type ReadingIdentity = Pick<MeasureReading, 'when' | 'value' | 'source' | 'quote'>;

export const readingIdentity = ({ when, value, source, quote }: MeasureReading): ReadingIdentity => ({ when, value, source, quote });

/** Where the reading named by `identity` now stands in `readings`, or `null` once it is gone. */
export function readingIndexOf(readings: readonly MeasureReading[], identity: ReadingIdentity): number | null {
  const at = readings.findIndex((reading) =>
    reading.when === identity.when && reading.value === identity.value && reading.source === identity.source && reading.quote === identity.quote);
  return at === -1 ? null : at;
}
