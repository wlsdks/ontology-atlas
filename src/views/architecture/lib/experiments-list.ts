import type { ExperimentRecord } from '@/shared/lib/project-source/tauri-harness-experiments';

export interface SubjectOption {
  subject: string;
  count: number;
}

/** The names records test, the most-tested first, then by name. O(records · subjects). */
export function subjectOptions(records: readonly ExperimentRecord[]): SubjectOption[] {
  const counts = new Map<string, number>();
  for (const record of records) for (const subject of record.subjects) counts.set(subject, (counts.get(subject) ?? 0) + 1);
  return [...counts]
    .map(([subject, count]) => ({ subject, count }))
    .sort((a, b) => b.count - a.count || (a.subject < b.subject ? -1 : a.subject > b.subject ? 1 : 0));
}

/** The records that name `subject`, in the list's order; every record without one. */
export function recordsTesting(records: readonly ExperimentRecord[], subject: string | undefined): readonly ExperimentRecord[] {
  return subject === undefined ? records : records.filter((record) => record.subjects.includes(subject));
}
