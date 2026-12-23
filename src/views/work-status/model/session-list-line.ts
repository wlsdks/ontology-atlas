import type { SessionListStatus } from '@/shared/lib/work-status/use-agent-sessions';

export type UnreadableReason = 'timedOut' | 'late' | 'failed' | 'unknownForm' | 'refused' | 'atlasFailed';

/**
 * What the status line says of the session-list read. `on` carries what is true right now, when
 * that is known: the list was read, or no Claude Code runs so nothing is. `hidden`: this system
 * never runs the read, so there is nothing to say or switch. `absent`: Claude Code is not on this
 * computer, which is a fact and no failure. `next`: when the list is read again, `soon` by its own
 * ask, `withPrograms` by the slower read of the programs, `never` once Atlas has stopped that read.
 */
export type SessionListLine =
  | { kind: 'hidden' }
  | { kind: 'off' }
  | { kind: 'on'; now: 'read' | 'noSession' | null }
  | { kind: 'absent' }
  | { kind: 'unreadable'; reason: UnreadableReason; next: 'soon' | 'withPrograms' | 'never' };

export function sessionListLine(status: SessionListStatus, areProgramsStopped = false): SessionListLine {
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
    case 'refused':
      return { kind: 'unreadable', reason: status, next: areProgramsStopped ? 'never' : 'withPrograms' };
    default:
      return { kind: 'unreadable', reason: status, next: 'soon' };
  }
}
