import type { SessionListStatus } from '@/shared/lib/work-status/use-agent-sessions';

export type UnreadableReason = 'timedOut' | 'late' | 'failed' | 'unknownForm' | 'refused';

/**
 * What the status line says of the session-list read. `on` carries what is true right now, when
 * that is known: the list was read, or no Claude Code runs so nothing is. `hidden`: this system
 * never runs the read, so there is nothing to say or switch. `absent`: Claude Code is not on this
 * computer, which is a fact and no failure.
 */
export type SessionListLine =
  | { kind: 'hidden' }
  | { kind: 'off' }
  | { kind: 'on'; now: 'read' | 'noSession' | null }
  | { kind: 'absent' }
  | { kind: 'unreadable'; reason: UnreadableReason };

export function sessionListLine(status: SessionListStatus): SessionListLine {
  switch (status) {
    case 'unsupported':
      return { kind: 'hidden' };
    case 'off':
      return { kind: 'off' };
    case 'pending':
      return { kind: 'on', now: null };
    case 'read':
    case 'noSession':
      return { kind: 'on', now: status };
    case 'notFound':
      return { kind: 'absent' };
    default:
      return { kind: 'unreadable', reason: status };
  }
}
