import { useMemo, useState } from 'react';

import type { SessionPlace } from '@/shared/contract/tickets';
import { useSessionListReadEnabled, useSessionNamesEnabled } from '@/shared/lib/preferences/work-status-preferences';
import { useAgentSessions } from '@/shared/lib/work-status/use-agent-sessions';
import { useStepsReadEnabled, useStepsReadSwitch } from '@/shared/lib/work-status/use-steps-read';
import { useStepTrail } from '@/shared/lib/work-status/use-step-trail';

import { NONE_SEEN, seenAfter } from './activity/seen-commands';
import { areStepsTold, stepsOfTicket, type StepOfTicket, type StepsTold } from './steps-of-ticket';

export interface StepsRead {
  steps: readonly StepOfTicket[];
  told: StepsTold;
}

/** What the agent of an open ticket did lately, read as Work reads it and under its two switches; nothing is asked while `isAsked` is false. */
export function useStepsOfTicket(at: SessionPlace | null, isAsked: boolean): StepsRead {
  const isListOn = useSessionListReadEnabled();
  const isStepsOn = useStepsReadEnabled();
  const isNamesOn = useSessionNamesEnabled();
  const isOn = isListOn && isStepsOn;
  useStepsReadSwitch(isStepsOn);
  const worktree = at?.worktree ?? null;
  const asked = isAsked ? (at?.repositoryPath ?? null) : null;
  const { rows, status } = useAgentSessions(asked, isListOn, isNamesOn, undefined, isOn);
  const { hands, status: trailStatus } = useStepTrail(asked, isOn);
  const [read, setRead] = useState({ rows, hands, seen: NONE_SEEN });
  if (read.rows !== rows || read.hands !== hands) setRead({ rows, hands, seen: seenAfter(read.seen, rows, hands) });
  const { seen } = read;
  const isReadingSessions = asked !== null && status === 'pending';
  const isReadingTrail = trailStatus === 'pending';
  const told = asked === null ? 'not-told' : areStepsTold(worktree, rows, hands, { sessions: isReadingSessions, trail: isReadingTrail });
  const steps = useMemo(() => stepsOfTicket(worktree, rows, hands, seen), [worktree, rows, hands, seen]);
  return { steps, told };
}
