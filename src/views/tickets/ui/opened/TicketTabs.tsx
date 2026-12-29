import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { TabBar } from '@/shared/ui/controls/tab-bar';

type TicketTab = 'plan' | 'left' | 'history';

/** The parts of an opened ticket, one at a time. The one a person chose stays as they go from ticket to ticket; `left` is there where something was left. */
export function TicketTabs({ root, openLeft, plan, left, history }: { root: string; /** The lines that nobody settled yet. */ openLeft: number; plan: ReactNode; left: ReactNode | null; history: ReactNode }) {
  const t = useTranslations('tickets.tabs');
  const [chosen, choose] = useArrivalMemory<TicketTab>(`tickets:tab:${root}`, 'plan');
  const panes: Record<TicketTab, ReactNode> = { plan, left, history };
  const shown = panes[chosen] === null ? 'plan' : chosen;
  const items = [
    { key: 'plan', label: t('plan'), testId: 'ticket-tab-plan' },
    ...(left === null ? [] : [{ key: 'left', label: t('left'), testId: 'ticket-tab-left', ...(openLeft > 0 ? { count: openLeft } : {}) }]),
    { key: 'history', label: t('history'), testId: 'ticket-tab-history' },
  ];
  return (
    <>
      <div className="mt-3"><TabBar items={items} activeKey={shown} onSelect={(key) => choose(key as TicketTab)} ariaLabel={t('label')} idPrefix="ticket" /></div>
      <div key={shown} id={`ticket-tabpanel-${shown}`} role="tabpanel" aria-labelledby={`ticket-tab-${shown}`} className="motion-swap-in">{panes[shown]}</div>
    </>
  );
}
