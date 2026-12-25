import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import { selectOnAgentsPage } from '@/shared/lib/agent-chat/agents-page-selection';
import { buttonVariants } from '@/shared/ui';
import { ConnectInAgents } from '@/shared/ui/agent-dock/connect-in-agents';
import { Link } from '@/shared/ui/routing/link';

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
  const t = useTranslations('acpChat.trouble');
  const door = `${buttonVariants({ size, variant })} flex-none`;
  return (
    <>
      {children}
      {repair?.kind === 'signIn' ? <ConnectInAgents runtimeId={repair.runtimeId} className={door} /> : repair ? (
        <Link
          {...AGENTS_CHAT_ADDRESS}
          onClick={() => selectOnAgentsPage(repair.runtimeId)}
          data-testid="teach-agent-setup"
          className={door}
        >
          {t('launch.door')}
        </Link>
      ) : null}
    </>
  );
}
