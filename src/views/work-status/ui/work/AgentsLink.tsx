import { useTranslations } from 'use-intl';

import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import type { AccountRefusal } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { CLAUDE_RUNTIME } from '@/shared/lib/agent-chat/agent-runtimes';
import { selectOnAgentsPage } from '@/shared/lib/agent-chat/agents-page-selection';
import { buttonVariants } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

/** What a person puts right on Agents: an account, or an agent that is not on this computer yet. */
export type AgentsDoor = 'accounts' | 'setUp';
export const doorOf = (why: AccountRefusal): AgentsDoor => (why.is === 'noProgram' ? 'setUp' : 'accounts');

export function AgentsLink({ door, runtime = CLAUDE_RUNTIME }: { door: AgentsDoor; /** The agent that is to be set up. */ runtime?: string }) {
  const t = useTranslations('workStatus');
  const className = buttonVariants({ size: 'xs', variant: 'outline', className: 'flex-none' });
  if (door === 'accounts') return <Link to="/$locale/agents/" data-testid="work-accounts" className={className}>{t('taskAccount.manage')}</Link>;
  return <Link {...AGENTS_CHAT_ADDRESS} onClick={() => selectOnAgentsPage(runtime)} data-testid="work-set-up-agent" className={className}>{t('taskAccount.setUp')}</Link>;
}
