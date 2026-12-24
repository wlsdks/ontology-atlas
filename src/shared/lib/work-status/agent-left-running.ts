import { call } from '../atlas-client/call';
import { isWorkStatusAvailable } from './tauri-work-status';

/**
 * Whether a command the agent program `agentPid` of a conversation here started, such as a dev
 * server, still runs: it ends with the agent. `null` where that cannot be told.
 */
export async function agentLeftRunning(agentPid: number): Promise<boolean | null> {
  if (!isWorkStatusAvailable()) return null;
  const reply = await call('work_status_left_running', { agentPid });
  // eslint-disable-next-line no-restricted-syntax -- `null` is this answer's own "cannot be told", which ends no agent early
  return reply.kind === 'ok' ? reply.value : null;
}
