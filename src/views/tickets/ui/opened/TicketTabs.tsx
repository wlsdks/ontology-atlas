import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { TabBar } from '@/shared/ui/controls/tab-bar';

const TABS = ['plan', 'history', 'activity'] as const;
type TicketTab = (typeof TABS)[number];

/** The names stand as large as what they open, 28px apart, with the line under the name alone. */
const NAMES = 'mt-4.5 [&_[role=tab]]:mb-0 [&_[role=tab]]:min-h-10.75 [&_[role=tab]]:px-0 [&_[role=tab]>span]:text-body-lg [&_[role=tab]>span]:leading-body-lg [&_[role=tablist]]:ml-0 [&_[role=tablist]]:gap-7';

/** The parts of an opened ticket, one at a time. The one a person chose stays as they go from ticket to ticket, past one that does not have it; `activity` is there while it is told, and last, so that it moves no other name. */
export function TicketTabs({ root, plan, activity, history }: { root: string; plan: ReactNode; activity: ReactNode | null; history: ReactNode }) {
  const t = useTranslations('tickets.tabs');
  const [chosen, choose] = useArrivalMemory<TicketTab>(`tickets:tab:${root}`, 'plan');
  const panes: Record<TicketTab, ReactNode> = { plan, activity, history };
  const shown = panes[chosen] === null ? 'plan' : chosen;
  const items = TABS.filter((tab) => panes[tab] !== null).map((tab) => ({ key: tab, label: t(tab), testId: `ticket-tab-${tab}` }));
  return (
    <>
      <div className={NAMES}><TabBar items={items} activeKey={shown} onSelect={(key) => choose(key as TicketTab)} ariaLabel={t('label')} idPrefix="ticket" /></div>
      <div key={shown} id={`ticket-tabpanel-${shown}`} role="tabpanel" aria-labelledby={`ticket-tab-${shown}`} className="motion-swap-in">{panes[shown]}</div>
    </>
  );
}
