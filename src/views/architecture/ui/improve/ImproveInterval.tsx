import { useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { useTranslations } from 'use-intl';

import {
  HARNESS_IMPROVE_CHECK_INTERVALS,
  type HarnessImproveCheckInterval,
} from '@/shared/lib/harness-improve/tauri-harness-improve';
import { cn } from '@/shared/lib/cn';
import { useRovingRadioGroup } from '@/shared/lib/keyboard/use-roving-radio-group';
import { Button, controlClass } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { ImprovePopover } from './ImprovePopover';

/** `h6` reads 6: the hours between two checks. */
export function intervalHours(interval: HarnessImproveCheckInterval): number {
  return Number(interval.slice(1));
}

/**
 * How often the background check runs, chosen in a popover from Improve's header: the six
 * intervals as one single-select list, the hint on what holds a check back, and Check now.
 */
export function ImproveInterval({
  interval,
  canCheck,
  onChoose,
  onCheckNow,
}: {
  interval: HarnessImproveCheckInterval;
  canCheck: boolean;
  onChoose: (interval: HarnessImproveCheckInterval) => Promise<void>;
  onCheckNow: () => void;
}) {
  const t = useTranslations('harnessImprove');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<HarnessImproveCheckInterval | null>(null);
  const choose = (next: HarnessImproveCheckInterval) => {
    setBusy(true);
    onChoose(next).then(
      () => setSaved(next),
      () => setSaved(null),
    ).finally(() => setBusy(false));
  };
  const group = useRovingRadioGroup({ value: interval, values: HARNESS_IMPROVE_CHECK_INTERVALS, onChange: choose, busy });
  return (
    <ImprovePopover
      testId="harness-improve-interval-panel"
      title={t('interval.title')}
      trigger={({ ref, ...props }) => (
        <button
          ref={ref}
          type="button"
          data-testid="harness-improve-interval"
          data-interval={interval}
          className={controlClass({ shape: 'link', size: 'lg', tone: 'secondary', hoverInk: 'strong', className: 'gap-1' })}
          {...props}
        >
          {t('interval.trigger', { hours: intervalHours(interval) })}
          <ChevronDown size={ICON_SIZE.sm} aria-hidden />
        </button>
      )}
    >
      <div {...group.groupProps} aria-label={t('interval.title')} className="flex flex-col" data-testid="harness-improve-interval-options">
        {HARNESS_IMPROVE_CHECK_INTERVALS.map((option, index) => {
          const checked = option === interval;
          return (
            <button
              key={option}
              type="button"
              {...group.itemProps(index)}
              data-popover-focus={checked ? '' : undefined}
              data-testid="harness-improve-interval-option"
              data-interval={option}
              className={controlClass({ shape: 'row', active: checked, className: 'w-full justify-between' })}
            >
              <span>{t('interval.option', { hours: intervalHours(option) })}</span>
              <Check size={ICON_SIZE.sm} aria-hidden className={cn(!checked && 'invisible')} />
            </button>
          );
        })}
      </div>
      <p className="text-label text-[color:var(--color-text-tertiary)]">{t('interval.hint')}</p>
      {saved === interval ? (
        <p role="status" data-testid="harness-improve-interval-saved" className="text-label text-[color:var(--color-text-secondary)]">
          {t('interval.saved', { hours: intervalHours(interval) })}
        </p>
      ) : null}
      {canCheck ? (
        <div className="flex border-t border-[color:var(--color-divider)] pt-2.5">
          <Button variant="outline" size="sm" data-testid="harness-improve-check-now" onClick={onCheckNow}>
            {t('action.checkNow')}
          </Button>
        </div>
      ) : null}
    </ImprovePopover>
  );
}
