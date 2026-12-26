import { call } from '@/shared/lib/atlas-client/call';
import { readAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';

/** The person's setting. While every write asks, the app ends an agent that a page left behind, since nobody would ask for it. */
export async function tellAsking(): Promise<void> {
  await call('agents_asking', { everyWrite: readAskBeforeEveryWrite() });
}
