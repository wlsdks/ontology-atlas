import { useTranslations } from 'use-intl';

import { terminalAccount } from '@/shared/lib/agent-accounts/agent-accounts-link';
import type { WorkRow } from '@/widgets/work-monitor';

import { useStartAccounts } from '../new-worktree/use-start-accounts';

/** The accounts of Claude Code, and by which name a row tells its agent: the account's where there are several. */
export function useAgentNames(project: string | null) {
  const tool = useTranslations('workStatus.tool');
  const t = useTranslations('workStatus.startWork.start');
  const { accounts } = useStartAccounts(project);
  const agentNameOf = (row: WorkRow): string | null => {
    const agent = row.session?.agent.tool ?? 'claudeCode';
    if (row.kind === 'task' && row.task.isWithoutAgent && !row.session) return null;
    if (row.kind !== 'task' || agent !== 'claudeCode' || accounts.length < 2) return tool(agent);
    return row.task.account?.name ?? accounts.find(({ id }) => id === terminalAccount)?.name ?? t('terminalAccount');
  };
  return { accounts, agentNameOf };
}
