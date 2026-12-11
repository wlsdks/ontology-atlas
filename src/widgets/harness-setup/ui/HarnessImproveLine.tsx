import { useFormatter, useNow, useTranslations } from 'use-intl';

import { useHarnessImprove } from '@/entities/harness-improve';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { withSearch } from '@/shared/lib/navigation/app-address';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';

const IMPROVE_ADDRESS = withSearch(DESTINATION_ADDRESS.architecture, { view: 'improve' });

/**
 * Setup's one line about Improve once something is kept: how many changes are kept, how many are
 * still being watched, and when the last check ran, with the way to Improve. Nothing before a Keep,
 * on the web, or while the state is read.
 */
export function HarnessImproveLine({ sourceRoot }: { sourceRoot: string }) {
  const t = useTranslations('harnessImprove.setupLine');
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const { load } = useHarnessImprove(sourceRoot);
  if (load.status !== 'ready') return null;
  const { kept, status } = load.state;
  if (kept.length === 0 || status.checkedAtMs === null) return null;
  const watching = kept.filter((row) => row.watching !== null).length;
  return (
    <p
      data-testid="harness-improve-line"
      className="flex min-w-0 shrink-0 flex-wrap items-baseline gap-x-3 gap-y-1 text-label text-[color:var(--color-text-tertiary)]"
    >
      <span className="tabular-nums">
        {t('text', { kept: kept.length, watching, time: format.relativeTime(status.checkedAtMs, now) })}
      </span>
      <Link {...IMPROVE_ADDRESS} data-testid="harness-improve-line-open" className={controlClass({ shape: 'link', tone: 'accent', className: 'text-label' })}>
        {t('open')}
      </Link>
    </p>
  );
}
