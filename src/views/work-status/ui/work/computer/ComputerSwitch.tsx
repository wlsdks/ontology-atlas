import { useTranslations } from 'use-intl';

import { TabBar } from '@/shared/ui';

import type { MonitorTab } from '../../../model/monitor-view';

export const COMPUTER_TABS = ['resources', 'timeline'] as const satisfies readonly MonitorTab[];
export type ComputerTab = (typeof COMPUTER_TABS)[number];

/** Beside the name in the title bar, where a task has its conversation and its terminal. */
export function ComputerSwitch({ tab, onChoose }: { tab: ComputerTab; onChoose: (tab: ComputerTab) => void }) {
  const t = useTranslations('workStatus');
  return (
    <TabBar
      ariaLabel={t('startWork.computer')}
      variant="segmented"
      idPrefix="monitor"
      testId="monitor-tabs"
      activeKey={tab}
      onSelect={(key) => {
        const next = COMPUTER_TABS.find((each) => each === key);
        if (next) onChoose(next);
      }}
      items={COMPUTER_TABS.map((key) => ({ key, label: t(`tab.${key}`), testId: `monitor-tab-${key}` }))}
    />
  );
}
