import { useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { useTranslations } from 'use-intl';

import {
  HARNESS_IMPROVE_CHECK_INTERVALS,
  type HarnessImproveCheckInterval,
} from '@/shared/lib/harness-improve/tauri-harness-improve';
import { cn } from '@/shared/lib/cn';
import { useRovingRadioGroup } from '@/shared/lib/keyboard/use-roving-radio-group';
import { Button, Checkbox, controlClass } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { ImprovePopover } from './ImprovePopover';

/** `h6` reads 6: the hours between two checks. */
export function intervalHours(interval: HarnessImproveCheckInterval): number {
  return Number(interval.slice(1));
}

/**
 * How often the background check runs, chosen in a popover from Improve's header: the six
 * intervals as one single-select list, the background switch with the hint on what holds a check
 * back, and Check now.
 */
export function ImproveInterval({
  interval,
  enabled,
  canCheck,
  onChoose,
  onSwitch,
  onCheckNow,
}: {
  interval: HarnessImproveCheckInterval;
  enabled: boolean;
  canCheck: boolean;
  onChoose: (interval: HarnessImproveCheckInterval) => Promise<void>;
  onSwitch: (enabled: boolean) => Promise<void>;
  onCheckNow: () => void;
}) {
  const t = useTranslations('harnessImprove');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const save = (write: Promise<void>) => {
    setBusy(true);
    setSaved(false);
    write.then(
      () => setSaved(true),
      () => setSaved(false),
    ).finally(() => setBusy(false));
  };
  const choose = (next: HarnessImproveCheckInterval) => save(onChoose(next));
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
      <div className="flex flex-col gap-1 border-t border-[color:var(--color-divider)] pt-2.5">
        <Checkbox
          label={t('interval.switch')}
          checked={enabled}
          disabled={busy}
          data-testid="harness-improve-switch"
          aria-describedby="harness-improve-interval-hint"
          onChange={(event) => save(onSwitch(event.target.checked))}
        />
        <p id="harness-improve-interval-hint" className="pl-6 text-label text-[color:var(--color-text-tertiary)]">{t('interval.hint')}</p>
      </div>
      <div className="flex min-h-8 items-center gap-3 border-t border-[color:var(--color-divider)] pt-2.5">
        {canCheck ? (
          <Button variant="outline" size="sm" data-testid="harness-improve-check-now" onClick={onCheckNow}>
            {t('action.checkNow')}
          </Button>
        ) : null}
        <p role="status" data-testid="harness-improve-interval-saved" className="text-label text-[color:var(--color-text-secondary)]">
          {saved ? t('interval.saved') : ''}
        </p>
      </div>
    </ImprovePopover>
  );
}
