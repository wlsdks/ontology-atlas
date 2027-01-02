import { useTranslations } from 'use-intl';

import { terminalAccount } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { agentOf } from '@/shared/lib/started-work/task-agents';
import { useTaskAgentName, type WorkRow } from '@/widgets/work-monitor';

import { useStartAccounts } from '../new-worktree/use-start-accounts';

/** Beside its mark, where a row has room for a word of it. */
const SHORT: Readonly<Record<string, string>> = { copilot: 'Copilot' };

/** The accounts of Claude Code, and by which name a row tells its agent: the account's where there are several. */
export function useAgentNames(project: string | null) {
  const tool = useTranslations('workStatus.tool');
  const nameOfAgent = useTaskAgentName();
  const t = useTranslations('workStatus.startWork.start');
  const { accounts } = useStartAccounts(project);
  const agentNameOf = (row: WorkRow): string | null => {
    if (row.kind === 'task' && row.task.isWithoutAgent && !row.session) return null;
    if (row.kind !== 'task' || row.task.isWithoutAgent) return tool(row.session?.agent.tool ?? 'claudeCode');
    if (!agentOf(row.task.program)?.taskPicksAccount || accounts.length < 2) return SHORT[row.task.program] ?? nameOfAgent(row.task.program);
    return row.task.account?.name ?? accounts.find(({ id }) => id === terminalAccount)?.name ?? t('terminalAccount');
  };
  return { accounts, agentNameOf };
}
