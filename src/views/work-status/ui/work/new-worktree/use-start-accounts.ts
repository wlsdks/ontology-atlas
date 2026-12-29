import { useEffect, useState } from 'react';

import { usePlanUsage, type UsedLimit } from '@/features/agent-accounts';
import { terminalAccount, type AccountId, type AccountList } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { agentAccountsLink } from '@/shared/lib/agent-accounts/tauri-agent-accounts-link';

/** An account of Claude Code a task can open on. */
export interface StartAccount {
  id: AccountId;
  /** `null` for the terminal's own until the person names it. */
  name: string | null;
  canOpen: boolean;
  /** How much of its plan is used; empty where Atlas has no figure. */
  limits: readonly UsedLimit[];
}

export interface StartAccounts {
  accounts: readonly StartAccount[];
  /** The one a task of the project opens on unless another is picked. */
  opensOn: AccountId | null;
}

const NONE: StartAccounts = { accounts: [], opensOn: null };

/** The accounts a new task of `project` can open on, from Atlas's own list: no tool is asked anything. */
export function useStartAccounts(project: string | null): StartAccounts {
  const plans = usePlanUsage();
  const [read, setRead] = useState<{ of: string; list: AccountList } | null>(null);
  useEffect(() => {
    if (project === null) return undefined;
    let isStale = false;
    agentAccountsLink.list(project).then((told) => {
      if (!isStale && told.is === 'done') setRead({ of: project, list: told.value });
    }, () => undefined);
    return () => void (isStale = true);
  }, [project, plans.nowMs]);
  if (read === null || read.of !== project) return NONE;
  const { accounts, chosen } = read.list;
  return {
    accounts: accounts.map(({ id, name, folderIsThere, shellDecides }) => ({
      id,
      name,
      canOpen: folderIsThere && (id === terminalAccount || !shellDecides),
      limits: plans.accounts.find((plan) => plan.id === id)?.usage.limits ?? [],
    })),
    opensOn: chosen?.is === 'account' ? chosen.id : null,
  };
}
