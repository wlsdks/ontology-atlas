import type { HandRecord, LastTurn } from '../contract';
import type { HandState } from './fold-hand-state';

type Told = Pick<HandState, 'permission' | 'picks' | 'records'>;

const wasLetIn = ({ ending }: HandRecord) => ending.kind !== 'permission-off';

/**
 * What stands between the hand and the apps in macOS, as far as Atlas can tell; `null` once nothing does.
 * Only the running helper can say it, so after a start it is not known until somebody asks: `unchecked`
 * where the last turn shows that macOS allowed it, `setUp` where nothing does.
 */
export function macosNoticeOf({ permission, picks, records }: Told): 'setUp' | 'gone' | 'unchecked' | 'missing' | null {
  if (permission === 'off') return records.some(wasLetIn) ? 'gone' : 'setUp';
  if (permission === 'unknown') {
    const last = records.at(-1);
    return last && wasLetIn(last) ? 'unchecked' : 'setUp';
  }
  return picks.some((pick) => pick.permission === 'this-app-not') ? 'missing' : null;
}

/** The hand in one word, for a place that only leads to its tab. */
export function handStandingOf(state: HandState): 'off' | 'notSetUp' | 'unchecked' | 'ready' {
  if (!state.switch.isOn) return 'off';
  if (state.permission === 'allowed') return 'ready';
  return macosNoticeOf(state) === 'unchecked' ? 'unchecked' : 'notSetUp';
}

/** The apps agents were in, each with its last turn, the newest first. */
export function usedAppsOf({ records }: Pick<HandState, 'records'>): { app: HandRecord['app']; last: LastTurn }[] {
  const seen = new Set<string>();
  return records.toReversed().flatMap(({ app, ending, startedAt, tookMs }) => {
    if (seen.has(app.id)) return [];
    seen.add(app.id);
    return [{ app, last: { ending: ending.kind, endedAt: new Date(Date.parse(startedAt) + tookMs).toISOString() } }];
  });
}
