import type { AskedMap, WorkWithoutTicketOutput } from '@/shared/contract/tickets';
import { call } from '@/shared/lib/atlas-client/call';
import type { LiveFact } from '@/shared/lib/live-fact/live-facts';
import { useLiveFact } from '@/shared/lib/live-fact/use-live-fact';

const EVERY_MS = 10_000;

/** The files of each worktree whose branch has commits and no ticket, kept current while the screen shows them. */
export const useWorkWithoutTicket = (repositoryPath: string, map: AskedMap | null): LiveFact<WorkWithoutTicketOutput> =>
  useLiveFact({ name: 'work without a ticket', repository: repositoryPath, everyMs: EVERY_MS }, async () => {
    const reply = await call('work_without_ticket', { repositoryPath, map });
    if (reply.kind === 'failed') throw new Error(reply.failure.code);
    return reply.value;
  });
