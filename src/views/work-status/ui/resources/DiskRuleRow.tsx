import { useId } from 'react';
import { useTranslations } from 'use-intl';

import type { Amount, BuildOutputRuleTold } from '@/shared/contract/work-status';
import { Select } from '@/shared/ui';

import { amountGb } from './disk-row';
import { pressRule } from './disk-run';

const OFF = 'off';
const GROUP = 'consent';

/** Under how much free space Atlas clears by itself in this repository, and the list that sets it. */
export function DiskRuleRow({ rule, isRefused }: { rule: BuildOutputRuleTold; isRefused: boolean }) {
  const t = useTranslations('workStatus.disk.rule');
  const words = useId();
  const { keepsFree, choices } = rule;
  // An amount of a larger disk stays on the list while it is the one that holds.
  const amounts = keepsFree === null || choices.includes(keepsFree) ? choices : [...choices, keepsFree];
  const options = [
    { value: OFF, label: t('stateOff'), group: GROUP },
    ...amounts.map(amount => ({ value: amount, label: t('choice', { size: amountGb(amount) }), group: GROUP })),
  ];
  return (
    <div data-testid="monitor-disk-rule" data-keeps-free={keepsFree ?? OFF} className="mt-2 flex h-7 items-center justify-between gap-4 text-[color:var(--color-text-secondary)]">
      <span id={words} role={isRefused ? 'alert' : undefined}>{isRefused ? t('refused') : keepsFree === null ? t('off') : t('on', { size: amountGb(keepsFree) })}</span>
      <Select size="sm" quiet className="-mr-1.5 flex-none" ariaLabelledby={words} data-testid="monitor-disk-rule-select"
        value={keepsFree ?? OFF} options={options} groups={[{ id: GROUP, label: t('consent'), description: t('whileOpen') }]}
        onChange={value => { if (value !== (keepsFree ?? OFF)) void pressRule(value === OFF ? null : (value as Amount)); }} />
    </div>
  );
}
