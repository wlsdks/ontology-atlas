import { useTranslations } from 'use-intl';

import { Tooltip } from '@/shared/ui';

const SHOWN = 2;

/** The first two ports and the count of the others; the pointer or the keyboard on the count names every one. */
export function PortNumbers({ ports }: { ports: readonly number[] }) {
  const t = useTranslations('workStatus.resources');
  const more = ports.slice(SHOWN);
  return (
    <span className="flex min-w-0 items-baseline gap-x-3 whitespace-nowrap text-[color:var(--color-text-primary)]">
      {ports.slice(0, SHOWN).map((port) => <span key={port} className="font-mono text-code tabular-nums">{port}</span>)}
      {more.length === 0 ? null : (
        <Tooltip content={<span className="font-mono tabular-nums">{ports.join(' ')}</span>} description={null} panelClassName="max-w-72" toggleOnPress>
          <button type="button" data-testid="monitor-more-ports" className="rounded-micro text-label leading-label text-[color:var(--color-text-tertiary)] outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]">
            <span aria-hidden>{t('morePorts', { count: more.length })}</span>
            <span className="sr-only">{more.join(' ')}</span>
          </button>
        </Tooltip>
      )}
    </span>
  );
}
