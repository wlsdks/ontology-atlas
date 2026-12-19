import { useMemo } from 'react';
import { useLocale } from 'use-intl';
import { useLocalVaultState } from '@/entities/vault-session';
import { useMapCheckRecheck, type MapCheckRecheck, type SchedulesRunnerValue } from '@/features/library-rounds';
import { useMapEvidenceStates, useOntologyInsight, useReviewRows, type MapEvidenceAvailability } from '@/features/vault-ontology';
import { buildRecheck, type Recheck } from './recheck';

/** The nightly map check as To recheck shows it. */
export interface RecheckMapCheck {
  found: MapCheckRecheck;
  /** The folder's check, when one is scheduled: with none finished, its row is the next step and not a second schedule. */
  scheduleId: string | null;
}

export interface RecheckReading {
  recheck: Recheck;
  availability: MapEvidenceAvailability;
  /** True until the first review read of this folder, and of its last map check, answers. */
  reading: boolean;
  /** Null where no check belongs: the example, a folder without concepts, one outside Git that never had a check. */
  mapCheck: RecheckMapCheck | null;
}

/**
 * What the open folder asks a person to recheck, by the rules Documents and the map already use: the
 * review queue (`useReviewRows`) and the map's own Git walk (`useMapEvidenceStates`), so every
 * screen names the same concepts, with what the last finished map check alone can find.
 */
export function useRecheck(runner: SchedulesRunnerValue | null): RecheckReading {
  const vault = useLocalVaultState('example');
  const { insight } = useOntologyInsight();
  const evidence = useMapEvidenceStates({ nodes: insight?.nodes, enabled: true });
  const review = useReviewRows();
  const checks = runner && runner.storeStatus !== 'no-vault' && !vault.example && (insight?.nodes.length ?? 0) > 0 ? runner.mapCheck : null;
  const found = useMapCheckRecheck(checks);
  const shown = checks !== null && !(found.state === 'none' && runner?.inRepository === false);
  const mapCheck = useMemo(
    () => (shown ? { found, scheduleId: checks?.schedules[0]?.id ?? null } : null),
    [checks, found, shown],
  );
  const locale = useLocale();
  const recheck = useMemo(
    () => buildRecheck({ nodes: insight?.nodes ?? [], reviewRows: review.rows, stalePaths: evidence.stalePaths, mapCheck: mapCheck?.found, locale }),
    [insight, review.rows, evidence.stalePaths, mapCheck, locale],
  );
  return { recheck, availability: evidence.availability, reading: review.reading || mapCheck?.found.state === 'reading', mapCheck };
}
