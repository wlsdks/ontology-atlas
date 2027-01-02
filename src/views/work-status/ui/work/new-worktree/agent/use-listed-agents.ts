import { useEffect, useState } from 'react';
import { useLocale } from 'use-intl';

import { AGENT_PROGRAMS } from '@/shared/contract/agent-programs';
import { detectAgentRuntimes } from '@/shared/lib/agent-chat/agent-runtimes';
import { nameOrder } from '@/shared/lib/locale-text/text-order';

/** What the list of all agents calls those a task can be given to. */
const LISTED_TWICE: ReadonlySet<string> = new Set<string>([...AGENT_PROGRAMS.map(({ id }) => id), 'github-copilot-cli', 'opencode', 'antigravity-acp']);

export interface ListedAgent {
  id: string;
  name: string;
  icon: string | null;
}

/** The agents Atlas knows and gives no task to, by name; `null` until they are read. */
export function useListedAgents(): readonly ListedAgent[] | null {
  const locale = useLocale();
  const [listed, setListed] = useState<readonly ListedAgent[] | null>(null);
  useEffect(() => {
    let isStale = false;
    const take = (agents: readonly ListedAgent[]) => {
      if (!isStale) setListed(agents);
    };
    detectAgentRuntimes().then(
      (found) => take((found ?? []).filter(({ id }) => !LISTED_TWICE.has(id)).map(({ id, label, icon }) => ({ id, name: label, icon })).sort((a, b) => nameOrder(locale)(a.name, b.name))),
      () => take([]),
    );
    return () => void (isStale = true);
  }, [locale]);
  return listed;
}
