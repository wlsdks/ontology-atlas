import { useMemo } from 'react';

import type { SessionPlace } from '@/shared/contract/tickets';
import { useSessionListReadEnabled, useSessionNamesEnabled } from '@/shared/lib/preferences/work-status-preferences';
import { useAgentSessions } from '@/shared/lib/work-status/use-agent-sessions';
import { useStepsReadEnabled, useStepsReadSwitch } from '@/shared/lib/work-status/use-steps-read';
import { useStepTrail } from '@/shared/lib/work-status/use-step-trail';

import { stepsOfTicket, type StepOfTicket } from './steps-of-ticket';

/** What the agent of an open ticket did lately, read as Work reads it and under its two switches; nothing is asked while `isAsked` is false. */
export function useStepsOfTicket(at: SessionPlace | null, isAsked: boolean): readonly StepOfTicket[] {
  const isListOn = useSessionListReadEnabled();
  const isStepsOn = useStepsReadEnabled();
  const isNamesOn = useSessionNamesEnabled();
  const isOn = isListOn && isStepsOn;
  useStepsReadSwitch(isStepsOn);
  const worktree = at?.worktree ?? null;
  const asked = isAsked ? (at?.repositoryPath ?? null) : null;
  const { rows } = useAgentSessions(asked, isListOn, isNamesOn, undefined, isOn);
  const { hands } = useStepTrail(asked, isOn);
  return useMemo(() => stepsOfTicket(worktree, rows, hands), [worktree, rows, hands]);
}
