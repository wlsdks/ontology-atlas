import { useTranslations } from 'use-intl';

import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import { selectOnAgentsPage } from '@/shared/lib/agent-chat/agents-page-selection';

import { buttonVariants } from '../controls/button';
import { Link } from '../routing/link';

/** Opens Agents at the row where this agent signs in, the one place that asks for a sign-in. */
export function ConnectInAgents({ runtimeId, className = buttonVariants({ size: 'md' }) }: { runtimeId: string; className?: string }) {
  const t = useTranslations('agentSetup.inAgents');
  return (
    <Link {...AGENTS_CHAT_ADDRESS} onClick={() => selectOnAgentsPage(runtimeId)} data-testid="connect-in-agents" className={className}>
      {t('open')}
    </Link>
  );
}
