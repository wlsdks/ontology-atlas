import type { ConversationShown } from '@/shared/contract/conversations';
import { agentLeftRunning } from '@/shared/lib/work-status/agent-left-running';

import { mayStartACommand } from '../tool-calls/may-start-a-command';

/** What the agent's commands left running on this computer, which ending the agent would end too. */
export function createLeftRunning(present: () => ConversationShown | null) {
  /** Rows up to here were told before this program ran. */
  let programAfter = 0;
  let told: { pid: number; mayHaveStarted: boolean } | null = null;

  const pid = () => {
    const now = present();
    const phase = now?.view.phase;
    if (!now?.program || !phase || phase.kind === 'at-rest') return null;
    return phase.kind === 'broken' && phase.trouble.kind === 'program-ended' ? null : now.program.pid;
  };

  const mayHaveStarted = () => told?.mayHaveStarted === true || (present()?.view.rows ?? []).some(({ id, body }) =>
    id > programAfter && body.kind === 'call' && body.call.told === 'live'
    && mayStartACommand({ title: body.call.title, toolKind: body.call.kind, rawInput: body.call.input ?? undefined }));

  /** Whether a command the agent started still runs; `null` where that cannot be told and it may have started one. */
  const ask = async (): Promise<boolean | null> => {
    const of = pid();
    if (of === null) return false;
    if ((present()?.view.waitsFor.count ?? 0) > 0) {
      told = { pid: of, mayHaveStarted: true };
      return true;
    }
    const mayHave = mayHaveStarted();
    const running = await agentLeftRunning(of);
    if (running !== null && pid() === of) told = { pid: of, mayHaveStarted: mayHave || running };
    return running ?? (mayHave ? null : false);
  };

  return {
    pid, ask,
    /** Another program runs from here on. */
    begins() {
      programAfter = present()?.view.rows.at(-1)?.id ?? 0;
      told = null;
    },
    programAfter: () => programAfter,
    /** Nothing is read for an agent that can have started none. */
    runs: async () => ((present()?.view.waitsFor.count ?? 0) > 0 || mayHaveStarted()) && await ask() === true,
    /** Something was once told of what runs under this program. */
    wasTold: () => told !== null,
  };
}
