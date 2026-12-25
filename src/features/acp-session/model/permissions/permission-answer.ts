import type { AcpPermissionRequest } from './permission-request';

export type PermissionOutcome =
  | { outcome: { outcome: 'selected'; optionId: string } }
  | { outcome: { outcome: 'cancelled' } };

export function selectedOutcome(optionId: string): PermissionOutcome {
  return { outcome: { outcome: 'selected', optionId } };
}

export function cancelledOutcome(): PermissionOutcome {
  return { outcome: { outcome: 'cancelled' } };
}

/**
 * The answer sent for a request: the person's choice when it really is an option of that request (a
 * screen returning a stale request's value would allow the wrong thing), else the reject option, else
 * cancelled, since no answer leaves the other side waiting forever. `null` is a refusal.
 */
export function permissionOutcome(
  options: AcpPermissionRequest['options'],
  chosen: string | null,
): PermissionOutcome {
  if (chosen && options.some((o) => o.optionId === chosen)) return selectedOutcome(chosen);
  const rejectOnce = options.find((o) => o.kind === 'reject_once');
  return rejectOnce ? selectedOutcome(rejectOnce.optionId) : cancelledOutcome();
}
