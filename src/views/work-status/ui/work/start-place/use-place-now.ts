import { useAskedMap } from '@/entities/vault-session';
import { call } from '@/shared/lib/atlas-client/call';
import type { LiveFact } from '@/shared/lib/live-fact/live-facts';
import { useLiveFact } from '@/shared/lib/live-fact/use-live-fact';
import { startedWorkAtPlace } from '@/shared/lib/started-work/tauri-started-work-link';

import { lastReasonOf, type LastReason, type PlaceRead } from './place-meeting';

const TASKS_EVERY_MS = 10_000;
/** The history behind the code changes only with a commit. */
const REASON_EVERY_MS = 60_000;

/** Which tasks change the place, kept current while it is shown. */
export function useTasksAtPlace(project: string, slug: string, attempt: number): LiveFact<PlaceRead> {
  const map = useAskedMap();
  return useLiveFact({ name: JSON.stringify(['tasks at place', slug, attempt]), repository: project, everyMs: TASKS_EVERY_MS }, async () => {
    if (map === null) throw new Error('no map');
    const reply = await startedWorkAtPlace(project, map, slug);
    if (reply.kind === 'failed') throw new Error(reply.failure.code);
    if (reply.value.kind === 'map-moved') throw new Error(reply.value.kind);
    return reply.value;
  });
}

/** Why the place was changed last; `null` where no commit behind its code says so. */
export function useLastReason(project: string, slug: string): LiveFact<LastReason | null> {
  const map = useAskedMap();
  return useLiveFact({ name: JSON.stringify(['last reason', slug]), repository: project, everyMs: REASON_EVERY_MS }, async () => {
    if (map === null) throw new Error('no map');
    const reply = await call('wiki_part', { repositoryPath: project, part: { kind: 'concept', slug, map } });
    if (reply.kind === 'failed') throw new Error(reply.failure.code);
    if (reply.value.kind !== 'read') throw new Error(reply.value.kind);
    return lastReasonOf(reply.value);
  });
}
