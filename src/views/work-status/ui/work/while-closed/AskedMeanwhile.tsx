import { useTranslations } from 'use-intl';

import { useClockTime } from '@/shared/lib/locale-text/use-clock-time';
import { StateGlyph, useAge } from '@/widgets/work-monitor';

/** Over the terminal of a task that waits since a time without Atlas: for how long, and since when. */
export function AskedMeanwhile({ askedAtMs, closedAtMs, nowMs }: { askedAtMs: number | null; closedAtMs: number; nowMs: number }) {
  const t = useTranslations('workStatus.whileClosed.asked');
  const clock = useClockTime(nowMs);
  const { words: age } = useAge(askedAtMs ?? nowMs, nowMs);
  return (
    <div role="status" data-testid="work-asked-meanwhile" className="flex min-h-11 flex-none items-center gap-3 border-b border-[color:var(--color-divider)] bg-[color:var(--color-elevated)] px-4.5 py-2">
      <StateGlyph glyph="waits" />
      <p className="min-w-0 text-body leading-body text-[color:var(--color-text-secondary)]">
        <strong className="mr-2 font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{askedAtMs === null ? t('waits') : t('waitsFor', { age })}</strong>
        {askedAtMs === null ? t('unknown') : t(askedAtMs < closedAtMs ? 'before' : 'meanwhile', { time: clock(askedAtMs) })}
      </p>
    </div>
  );
}
