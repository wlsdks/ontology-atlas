import { writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';

/** Which agent the Agents page's chat tab holds open; kept in this window so a return lands on it. */
export const AGENTS_PAGE_SELECTION_KEY = 'agents:selected';

/** Called before navigating to `AGENTS_CHAT_ADDRESS`, so the page opens on this agent. */
export function selectOnAgentsPage(runtimeId: string): void {
  writeArrivalMemory<string | null>(AGENTS_PAGE_SELECTION_KEY, runtimeId);
}
