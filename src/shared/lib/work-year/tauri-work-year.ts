import { call } from '@/shared/lib/atlas-client/call';
import { zoneOffsets } from '@/shared/lib/zone-offsets';

const MINUTE_MS = 60_000;

/**
 * A year of one person's work with agents in the open project, by the days of this computer's clock.
 * It reads the whole year's history, about a third of a second for 27,000 commits: ask once a visit.
 */
export function readWorkYear(vaultPath: string) {
  const zone = zoneOffsets(Date.now()).map(({ fromMs, minutes }) => ({ fromMinute: Math.floor(fromMs / MINUTE_MS), minutesEast: minutes }));
  return call('agent_work_year', { vaultPath, zone });
}

/** The days the read above has met until now; `null` before the first and once it ended. */
export const readWorkYearSoFar = (vaultPath: string) => call('agent_work_year_so_far', { vaultPath });
