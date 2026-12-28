import { dataBlock, oneLine } from '@/shared/lib/agent-request/data-block';

type Say = (key: string, values?: Record<string, string | number>) => string;

/**
 * What the person's agent is asked about one kind of problem: search today's code for it, have a
 * fresh agent check every find, and answer in the conversation. Each path stands alone in a block the
 * request calls data: a page can be named like an order.
 */
export function lookTodayRequest({ repository, page }: { repository: string; page: string }, say: Say): string {
  return say('checks.missed.today.prompt', { repository: dataBlock([oneLine(repository)]), page: dataBlock([oneLine(page)]) });
}
