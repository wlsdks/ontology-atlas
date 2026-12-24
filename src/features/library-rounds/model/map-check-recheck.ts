import type { KeptMapCheckFinding, MapCheckReading } from '@/entities/library-round';

export interface NamesGoneRow {
  conceptId: string;
  /** Each file its text names that is gone, in the check's order. */
  files: { path: string; deletedAt: string | null; isNew: boolean }[];
  isNew: boolean;
}

export interface AreaBehindRow {
  conceptId: string;
  daysBehind: number | null;
  isNew: boolean;
}

/** What the last finished check adds to To recheck. */
export type MapCheckRecheck =
  | { state: 'reading' }
  /** No check has finished in this folder. */
  | { state: 'none' }
  /** The result file could not be read. */
  | { state: 'failed' }
  /** A newer Atlas wrote the result file. */
  | { state: 'newer' }
  | {
      state: 'ready';
      checkedAt: string;
      /** Above 0 the lists are partial: this many concepts could not be compared. */
      notDated: number;
      /** The lists are partial: some folders were not read, so their concepts were not compared. */
      partlyListed: boolean;
      tooMany: boolean;
      /** One row per concept. */
      namesGone: NamesGoneRow[];
      areaBehind: AreaBehindRow[];
      /** Concepts whose code change or missing cited file is new, for the rows To recheck already draws. */
      newlyStale: ReadonlySet<string>;
    };

/** `null` while the file is being read. O(findings). */
export function selectMapCheckRecheck(reading: MapCheckReading | null): MapCheckRecheck {
  if (!reading) return { state: 'reading' };
  if (reading.status === 'none') return { state: 'none' };
  if (reading.status === 'unreadable') return { state: 'failed' };
  if (reading.status === 'newer') return { state: 'newer' };
  const { check } = reading;
  const newlyStale = new Set<string>();
  const areaBehind: AreaBehindRow[] = [];
  const namesGone = new Map<string, NamesGoneRow>();
  for (const finding of check.findings) {
    if (finding.rule === 'namesGoneFile') addGoneFile(namesGone, finding);
    else if (finding.rule === 'descriptionBehind') {
      areaBehind.push({ conceptId: finding.conceptId, daysBehind: finding.daysBehind, isNew: finding.isNew });
    } else if (finding.isNew) newlyStale.add(finding.conceptId);
  }
  return {
    state: 'ready',
    checkedAt: check.endedAt,
    notDated: check.notDated,
    partlyListed: check.partlyListed,
    tooMany: check.tooMany,
    namesGone: [...namesGone.values()],
    areaBehind,
    newlyStale,
  };
}

function addGoneFile(rows: Map<string, NamesGoneRow>, finding: KeptMapCheckFinding) {
  const row = rows.get(finding.conceptId) ?? { conceptId: finding.conceptId, files: [], isNew: false };
  row.files.push({ path: finding.path, deletedAt: finding.date, isNew: finding.isNew });
  row.isNew ||= finding.isNew;
  rows.set(finding.conceptId, row);
}
