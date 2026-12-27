import type { ReactNode } from 'react';

import { buttonVariants } from '@/shared/ui';
import { ConnectInAgents } from '@/shared/ui/agent-dock/connect-in-agents';

import type { RunFailure } from './use-run-failure';

interface Props {
  repair: RunFailure['repair'];
  size?: 'xs' | 'sm';
  variant?: 'outline';
  /** The press that only tries again. */
  children: ReactNode;
}

/** The presses under a failed run: a plain new try, and the way to Agents where the trouble ends there. */
export function RunRepair({ repair, size = 'sm', variant, children }: Props) {
  return (
    <>
      {children}
      {repair ? <ConnectInAgents runtimeId={repair.runtimeId} className={`${buttonVariants({ size, variant })} flex-none`} /> : null}
    </>
  );
}
