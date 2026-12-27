import { readArrivalMemory, writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';

/** Which agent the Agents page brings into view when it opens next. */
export const AGENTS_PAGE_SELECTION_KEY = 'agents:selected';

/** Called before navigating to `AGENTS_CHAT_ADDRESS`, so the page opens on this agent. */
export function selectOnAgentsPage(runtimeId: string): void {
  writeArrivalMemory<string | null>(AGENTS_PAGE_SELECTION_KEY, runtimeId);
}

export function selectedOnAgentsPage(): string | null {
  return readArrivalMemory<string | null>(AGENTS_PAGE_SELECTION_KEY) ?? null;
}

/** It is in view; a later visit starts where the person left the page. */
export function forgetAgentsPageSelection(): void {
  writeArrivalMemory<string | null>(AGENTS_PAGE_SELECTION_KEY, null);
}
