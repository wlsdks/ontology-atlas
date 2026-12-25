import type { SetupError, SetupPhase, SetupPlan, SetupProgress } from '@/features/agent-setup';

import type { ChatLane } from './agent-paths';

/**
 * Where an agent that Atlas sets up itself stands with its chat, from two readings: the list's detection and
 * the setup's own plan, which is newer after a press made here. Pure.
 */
export type OwnSignInState =
  | { kind: 'asking' }
  | { kind: 'signedIn' }
  | { kind: 'unconfirmed' }
  | { kind: 'signedOut' }
  | { kind: 'toInstall'; reason: 'install' | 'needsNode' }
  | { kind: 'waiting' }
  | { kind: 'notFinished'; oldKept: boolean }
  | { kind: 'installing'; progress: SetupProgress | null }
  | { kind: 'failed'; error: SetupError }
  | { kind: 'unsupported' };

/**
 * `phase` as the setup says it. `lastFailure` is an install that failed while nobody looked; while it takes something away (`removing`),
 * what stood before stays drawn.
 */
export function ownSignInStateOf(phase: SetupPhase, plan: SetupPlan | null, lane: ChatLane, lastFailure: SetupError | null = null): OwnSignInState {
  switch (phase.kind) {
    case 'waiting':
      return { kind: 'waiting' };
    case 'notFinished':
      return { kind: 'notFinished', oldKept: Boolean(phase.oldKept) };
    case 'installing':
      return { kind: 'installing', progress: phase.progress };
    case 'failed':
      return byLane(lane, plan) ?? { kind: 'failed', error: phase.error };
    case 'ready':
      return { kind: 'signedIn' };
    case 'signIn':
      return lane.reason === 'loginUnconfirmed' ? { kind: 'unconfirmed' } : { kind: 'signedOut' };
    case 'offer':
      return byLane(lane, plan) ?? (lastFailure ? { kind: 'failed', error: lastFailure } : toInstall(plan));
    case 'checking':
    case 'removing':
      return byLane(lane, plan) ?? (lane.reason === 'signIn' ? { kind: 'signedOut' } : phase.kind === 'removing' ? toInstall(plan) : { kind: 'asking' });
    case 'unsupported':
      return byLane(lane, plan) ?? { kind: 'unsupported' };
  }
}

/** A chat can open whatever the setup still lists: the connector alone comes with the first chat. */
function byLane(lane: ChatLane, plan: SetupPlan | null): OwnSignInState | null {
  if (lane.reason === 'checking' || lane.reason === 'detecting') return plan && !(plan.facts.program && plan.facts.runtime === 'found') ? null : { kind: 'asking' };
  if (lane.action !== 'chat') return null;
  return { kind: lane.reason === 'loginUnconfirmed' ? 'unconfirmed' : 'signedIn' };
}

function toInstall(plan: SetupPlan | null): OwnSignInState {
  return { kind: 'toInstall', reason: plan?.facts.program && plan.facts.runtime !== 'found' ? 'needsNode' : 'install' };
}
