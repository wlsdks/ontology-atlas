/**
 * What a tool row is doing: `running` shimmers; `awaiting` is a call open but blocked on the person's
 * permission answer, so it is still and says so; `settled` is every row whose call landed or was
 * abandoned.
 */
export type ToolRowPhase = 'running' | 'awaiting' | 'settled';

export function toolRowPhase(running: boolean, awaitingPermission: boolean): ToolRowPhase {
  if (!running) return 'settled';
  return awaitingPermission ? 'awaiting' : 'running';
}
