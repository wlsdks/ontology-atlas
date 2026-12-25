import { readArrivalMemory, writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';

/** Which agent the Agents page brings into view when it opens next. */
export const AGENTS_PAGE_SELECTION_KEY = 'agents:selected';
const SIGN_IN_KEY = 'agents:signs-in';

/** Called before navigating to `AGENTS_CHAT_ADDRESS`, so the page opens on this agent. */
export function selectOnAgentsPage(runtimeId: string): void {
  writeArrivalMemory<string | null>(AGENTS_PAGE_SELECTION_KEY, runtimeId);
}

/** As `selectOnAgentsPage`, for a press that already said "sign in": the page then opens with the ways to do it. */
export function signInOnAgentsPage(runtimeId: string): void {
  selectOnAgentsPage(runtimeId);
  writeArrivalMemory<string | null>(SIGN_IN_KEY, runtimeId);
}

export function selectedOnAgentsPage(): string | null {
  return readArrivalMemory<string | null>(AGENTS_PAGE_SELECTION_KEY) ?? null;
}

/** It is in view; a later visit starts where the person left the page. */
export function forgetAgentsPageSelection(): void {
  writeArrivalMemory<string | null>(AGENTS_PAGE_SELECTION_KEY, null);
}

export function cameToSignIn(runtimeId: string): boolean {
  return readArrivalMemory<string | null>(SIGN_IN_KEY) === runtimeId;
}

/** The page answered the press; a later visit starts from what is true then. */
export function forgetCameToSignIn(): void {
  writeArrivalMemory<string | null>(SIGN_IN_KEY, null);
}
