import type { AskedLine, NotSettledLine, RemoveHow, SettleHow } from '@/shared/contract/tickets';
import { offerAndPress } from '@/shared/lib/atlas-client/act';

/** Writes a ticket in the person's words, for the work in `worktree` where one is named, and settles by it the lines it takes up. `null`: nothing was written. */
export async function writeTicket(repositoryPath: string, asked: string, { from = [], worktree = null }: { from?: readonly AskedLine[]; worktree?: string | null } = {}): Promise<{ number: string; notSettled: NotSettledLine[] } | null> {
  const pressed = await offerAndPress('ticket_write', { repositoryPath, asked, from: [...from], worktree });
  const became = pressed.kind === 'ok' ? pressed.value[0] : null;
  return became?.kind === 'done' ? became.did : null;
}

/** Marks lines that tickets left as not needed, or opens them again. How many of them stand as they did; `null`: nothing was written. */
export async function settleLines(repositoryPath: string, lines: readonly AskedLine[], how: SettleHow): Promise<number | null> {
  const pressed = await offerAndPress('ticket_settle', { repositoryPath, lines: [...lines], how });
  const became = pressed.kind === 'ok' ? pressed.value[0] : null;
  return became?.kind === 'done' ? became.did.notSettled.length : null;
}

/** Takes a ticket off the list with its file, or puts back the one that was just removed. */
export async function removeTicket(repositoryPath: string, number: string, how: RemoveHow): Promise<boolean> {
  const pressed = await offerAndPress('ticket_remove', { repositoryPath, number, how });
  return pressed.kind === 'ok' && pressed.value[0]?.kind === 'done';
}
