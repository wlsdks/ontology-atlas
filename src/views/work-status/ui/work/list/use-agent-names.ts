import { useTranslations } from 'use-intl';

import { terminalAccount } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { runsElsewhere, type WorkRow } from '@/widgets/work-monitor';

import { isOfOtherAgent } from '../../../model/talk/told-standing';
import { useStartAccounts } from '../new-worktree/use-start-accounts';

/** Beside its mark, where a row has room for a word of it. */
const SHORT: Readonly<Record<string, string>> = { copilot: 'Copilot' };

/** The accounts of Claude Code, and by which name a row tells its agent: the account's where there are several. */
export function useAgentNames(project: string | null) {
  const tool = useTranslations('workStatus.tool');
  const t = useTranslations('workStatus.startWork.start');
  const { accounts } = useStartAccounts(project);
  const agentNameOf = (row: WorkRow): string | null => {
    const agent = row.session?.agent.tool ?? 'claudeCode';
    if (row.kind === 'task' && row.task.isWithoutAgent && !row.session) return null;
    if (row.kind === 'task' && row.task.otherAgent && isOfOtherAgent(row.task, runsElsewhere(row.task, row.session))) return SHORT[row.task.otherAgent.id] ?? row.task.otherAgent.name;
    if (row.kind !== 'task' || agent !== 'claudeCode' || accounts.length < 2) return tool(agent);
    return row.task.account?.name ?? accounts.find(({ id }) => id === terminalAccount)?.name ?? t('terminalAccount');
  };
  return { accounts, agentNameOf };
}
