import type { OrganizationMeasure, OrganizationMeasures } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

const NONE: readonly OrganizationMeasure[] = [];

/** The measures of the goal `slug` in a read of the folder's measures; none when it has none or nothing was read. */
export function measuresOfGoal(measures: OrganizationMeasures | null, slug: string): readonly OrganizationMeasure[] {
  return measures?.goals.find((goal) => goal.slug === slug)?.measures ?? NONE;
}

/** The latest value of a measure: its last reading, or `null` before the first. */
export function latestReading(measure: OrganizationMeasure) {
  return measure.readings.at(-1) ?? null;
}
