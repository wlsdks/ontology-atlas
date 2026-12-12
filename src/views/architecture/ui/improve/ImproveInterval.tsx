import { useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { useTranslations } from 'use-intl';

import {
  HARNESS_IMPROVE_CHECK_INTERVALS,
  type HarnessImproveCheckInterval,
} from '@/shared/lib/harness-improve/tauri-harness-improve';
import { cn } from '@/shared/lib/cn';
import { useRovingRadioGroup } from '@/shared/lib/keyboard/use-roving-radio-group';
import { Checkbox, Chip, controlClass } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { ImprovePopover, type PopoverMenu } from './ImprovePopover';

/** `h6` reads 6: the hours between two checks. */
export function intervalHours(interval: HarnessImproveCheckInterval): number {
  return Number(interval.slice(1));
}

/**
 * The six intervals as one single-select list. An arrow moves the choice and saves it, as a radio
 * group does; a press, Enter or Space picks one and closes the popover (`data-popover-close`).
 */
function IntervalOptions({
  interval,
  busy,
  onChoose,
}: {
  interval: HarnessImproveCheckInterval;
  busy: boolean;
  onChoose: (interval: HarnessImproveCheckInterval) => void;
}) {
  const t = useTranslations('harnessImprove');
  const group = useRovingRadioGroup({ value: interval, values: HARNESS_IMPROVE_CHECK_INTERVALS, onChange: onChoose, busy });
  return (
    <div {...group.groupProps} aria-label={t('interval.title')} className="flex flex-col" data-testid="harness-improve-interval-options">
      {HARNESS_IMPROVE_CHECK_INTERVALS.map((option, index) => {
        const checked = option === interval;
        return (
          <button
            key={option}
            type="button"
            {...group.itemProps(index)}
            data-popover-close=""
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
  );
}

/**
 * How often the background check runs, chosen in a popover on Improve's status row: the six
 * intervals and the background switch with the hint on what holds a check back. Check now stands
 * beside it on the row, not inside it.
 */
export function ImproveInterval({
  interval,
  enabled,
  menu,
  onChoose,
  onSwitch,
}: {
  interval: HarnessImproveCheckInterval;
  enabled: boolean;
  menu: PopoverMenu;
  onChoose: (interval: HarnessImproveCheckInterval) => Promise<void>;
  onSwitch: (enabled: boolean) => Promise<void>;
}) {
  const t = useTranslations('harnessImprove');
  const [busy, setBusy] = useState(false);
  const save = (write: Promise<void>) => {
    setBusy(true);
    write.catch(() => undefined).finally(() => setBusy(false));
  };
  return (
    <ImprovePopover
      testId="harness-improve-interval-panel"
      title={t('interval.title')}
      align="right"
      menu={menu}
      trigger={({ ref, ...props }) => (
        <Chip ref={ref} size="md" hoverInk="strong" data-testid="harness-improve-interval" data-interval={interval} {...props}>
          {t('interval.trigger', { hours: intervalHours(interval) })}
          <ChevronDown size={ICON_SIZE.sm} aria-hidden />
        </Chip>
      )}
    >
      <IntervalOptions interval={interval} busy={busy} onChoose={(next) => save(onChoose(next))} />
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
    </ImprovePopover>
  );
}
