import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { usePlanUsage, type PlanUsage } from '@/features/agent-accounts';
import { AGENT_PROGRAMS } from '@/shared/contract/agent-programs';
import { agentAccountsLink } from '@/shared/lib/agent-accounts/tauri-agent-accounts-link';
import type { AccountList } from '@/shared/lib/agent-accounts/agent-accounts-link';
import type { StartCommand } from '@/shared/contract/project-terminals';

import type { Startable } from '../../../model/work/started-programs';
import { projectDesk } from '../desk';
import { isInTheTerminal, useAgentRuntimes } from '../use-agent-runtimes';

export interface StartableAgent extends Startable {
  isSignedOut: boolean;
  /** Which account it opens on could not be read. */
  isAccountUnknown: boolean;
  /** How much of its plan is used, of the account it opens on; `null` where Atlas has no figure. */
  usage: PlanUsage['usage'] | null;
}

/** A command of the project, with the script's whole text. */
export type StartableCommand = Startable & { text: string };

export const startableCommand = ({ line, text }: StartCommand): StartableCommand => ({ line, name: line, agent: null, text });

export interface Startables {
  agents: readonly StartableAgent[];
  /** At most three, those a person starts most first. `null` until the file was read. */
  commands: readonly StartableCommand[] | null;
}

/**
 * What a press can start in the folder of `project`: the agents found on this computer and the commands of its
 * `package.json`. `null` until the agents are known. No tool is asked anything.
 */
export function useStartables(project: string): Startables | null {
  const runtimes = useAgentRuntimes();
  const [accounts, setAccounts] = useState<{ of: string; list: AccountList | null } | null>(null);
  const plans = usePlanUsage();
  useEffect(() => {
    let isStale = false;
    const take = (list: AccountList | null) => {
      if (!isStale) setAccounts({ of: project, list });
    };
    agentAccountsLink.list(project).then((told) => take(told.is === 'done' ? told.value : null), () => take(null));
    return () => void (isStale = true);
  }, [project, plans.nowMs]);
  const { start } = useSyncExternalStore(projectDesk.subscribe, () => projectDesk.of(project));
  const asked = accounts?.of === project ? accounts : null;
  const list = asked?.list ?? null;
  const isAccountUnknown = start?.isAccountUnknown === true || (asked !== null && list?.chosen?.is !== 'account');
  return useMemo(() => {
    if (runtimes === null) return null;
    const opensOn = list?.chosen?.is === 'account' ? list.chosen.id : null;
    const agents = AGENT_PROGRAMS.flatMap(({ id, command, tool, taskPicksAccount }): StartableAgent[] => {
      const found = runtimes.find((runtime) => runtime.id === id);
      if (!found || !isInTheTerminal(found)) return [];
      const account = taskPicksAccount ? list?.accounts.find((row) => row.id === opensOn) : undefined;
      return [{
        line: command,
        name: found.label,
        agent: tool,
        isSignedOut: account?.isSignedOut === true,
        isAccountUnknown: taskPicksAccount && isAccountUnknown,
        usage: (account && plans.accounts.find((plan) => plan.id === account.id)?.usage) ?? null,
      }];
    });
    return { agents, commands: start?.commands.map(startableCommand) ?? null };
  }, [runtimes, start, list, isAccountUnknown, plans.accounts]);
}
