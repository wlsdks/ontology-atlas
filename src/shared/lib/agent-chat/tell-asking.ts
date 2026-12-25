import { call } from '@/shared/lib/atlas-client/call';
import { readAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';

/** The person's setting, which the app asks by from the next request on. */
export async function tellAsking(): Promise<void> {
  await call('agents_asking', { everyWrite: readAskBeforeEveryWrite() });
}
