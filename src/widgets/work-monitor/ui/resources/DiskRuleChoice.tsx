import type { KeyboardEvent } from 'react';
import { useTranslations } from 'use-intl';

import type { Amount } from '@/shared/contract/work-status';
import { cn } from '@/shared/lib/cn';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';

import { useCommitAge } from '../use-commit-age';
import { amountGb, diskRowOf, type OfferedDisk } from './disk-row';
import { pressRule } from './disk-run';

const OFF = 'off';
const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };

/** A rule clears as soon as it is set, so an arrow only moves along the amounts; Enter or Space picks one. */
function moveAlong(event: KeyboardEvent<HTMLDivElement>) {
  const radios = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
  const at = radios.indexOf(event.target as HTMLElement);
  const step = STEPS[event.key];
  if (at < 0 || (step === undefined && event.key !== 'Home' && event.key !== 'End')) return;
  event.preventDefault();
  event.stopPropagation();
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? radios.length - 1 : Math.min(radios.length - 1, Math.max(0, at + step!));
  radios[next]?.focus();
}

/** Under how much free space Atlas clears by itself in this repository. The line over it says how that goes, else what it does. */
export function DiskRuleChoice({ disk, isRefused, nowMs }: { disk: OfferedDisk; isRefused: boolean; nowMs: number }) {
  const t = useTranslations('workStatus');
  const own = useTranslations('thisComputer.cleanUp');
  const age = useCommitAge();
  if (disk.rule === null) return null;
  const { keepsFree, choices } = disk.rule;
  // An amount of a larger disk stays among them while it is the one that holds.
  const amounts = keepsFree === null || choices.includes(keepsFree) ? choices : [...choices, keepsFree];
  const { line } = diskRowOf(disk, false, nowMs);
  const howItGoes = (): string | null => {
    if (keepsFree === null) return null;
    if (line.key === 'ruleMissed') return t('disk.rule.missed', { age: age(nowMs - line.sinceMs) });
    if (line.key === 'ruleResult') return t('disk.rule.result', { when: t('age.ago', { age: age(nowMs - Date.parse(line.endedAt)) }), size: line.sizeGb });
    return line.key === 'failed' || line.key === 'noGain' || line.key === 'nothing' ? t(`disk.${line.key}`) : null;
  };
  const isWrong = isRefused || (keepsFree !== null && (line.key === 'ruleMissed' || line.key === 'failed'));
  return (
    <div data-testid="monitor-disk-rule" data-keeps-free={keepsFree ?? OFF} onKeyDownCapture={moveAlong} className="flex flex-col gap-2 py-2">
      <p role={isRefused ? 'alert' : undefined} className={cn('text-body leading-body', isWrong ? 'text-[color:var(--color-danger-text-strong)]' : 'text-[color:var(--color-text-tertiary)]')}>{isRefused ? t('disk.rule.refused') : (howItGoes() ?? own('auto.note'))}</p>
      <SegmentedControl ariaLabel={own('auto.title')} testId="monitor-disk-rule-choice" size="lg" fill className="bg-[color:var(--color-overlay-recessed)]" value={keepsFree ?? OFF}
        options={[{ value: OFF, label: t('disk.rule.stateOff') }, ...amounts.map((amount) => ({ value: amount, label: own('gb', { size: amountGb(amount) }) }))]}
        onChange={(value) => { if (value !== (keepsFree ?? OFF)) void pressRule(value === OFF ? null : (value as Amount)); }} />
    </div>
  );
}
