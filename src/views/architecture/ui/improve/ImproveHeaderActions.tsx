import { useTranslations } from 'use-intl';

import type { HarnessImprove } from '@/entities/harness-improve';
import {
  HARNESS_IMPROVE_CHECK_INTERVALS,
  setHarnessImproveEnabled,
  setHarnessImproveInterval,
  type HarnessImproveCheckInterval,
} from '@/shared/lib/harness-improve/tauri-harness-improve';
import { Button, Select, useToast } from '@/shared/ui';
import { ACTIONS_AS_ICONS } from '@/shared/ui/layout/page-header-bar';

const OFF = 'off';

/** `h6` reads 6: the hours between two checks. */
export function intervalHours(interval: HarnessImproveCheckInterval): number {
  return Number(interval.slice(1));
}

/** Whether Check now stands in the header: after a first check, and not while one runs. */
export function headerCheckShown(status: { kind: string; checkedAtMs: number | null }): boolean {
  return status.checkedAtMs !== null && status.kind !== 'checking' && status.kind !== 'paused' && status.kind !== 'unsupported';
}

/**
 * Improve's actions in the page header: Auto check with its interval or Off in one quiet select,
 * and Check now once a first check has ended and while none runs. Before the first check the
 * first-check panel holds Check now; on Windows nothing is offered.
 */
export function ImproveHeaderActions({ improve }: { improve: HarnessImprove }) {
  const t = useTranslations('harnessImprove');
  const { load, actions } = improve;
  const toast = useToast();
  if (load.status !== 'ready' || load.state.status.kind === 'unsupported') return null;
  const { read, status } = load.state;
  // A refused change says so; the read after it shows the setting the app kept.
  const refusedPress = () => {
    toast.show(t('action.refused'), 'warning');
  };
  const write = (action: Promise<void>) => void action.catch(refusedPress).finally(actions.reload);
  const choose = (next: string) => {
    if (next === OFF) return write(setHarnessImproveEnabled(false));
    const interval = HARNESS_IMPROVE_CHECK_INTERVALS.find((each) => each === next);
    if (!interval) return;
    write(
      (async () => {
        if (!read.enabled) await setHarnessImproveEnabled(true);
        await setHarnessImproveInterval(interval);
      })(),
    );
  };
  return (
    <span className="inline-flex items-center gap-2">
      <span className="inline-flex items-center gap-1 text-label text-[color:var(--color-text-tertiary)]">
        <span aria-hidden className={ACTIONS_AS_ICONS.words}>{t('header.auto')}</span>
        <Select
          quiet
          size="sm"
          ariaLabel={t('header.auto')}
          data-testid="harness-improve-interval"
          value={read.enabled ? read.interval : OFF}
          options={[
            ...HARNESS_IMPROVE_CHECK_INTERVALS.map((interval) => ({ value: interval, label: t('interval.option', { hours: intervalHours(interval) }) })),
            { value: OFF, label: t('header.off') },
          ]}
          onChange={choose}
        />
      </span>
      {headerCheckShown(status) ? (
        <Button variant="outline" size="sm" data-testid="harness-improve-check-now" onClick={() => void actions.checkNow().catch(refusedPress)}>
          {t('action.checkNow')}
        </Button>
      ) : null}
    </span>
  );
}
