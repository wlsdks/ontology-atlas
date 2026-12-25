import { useTranslations } from 'use-intl';

/** A count of the ports there was no room to name; its tooltip and its spoken words name them. */
export function MorePorts({ ports }: { ports: readonly number[] }) {
  const t = useTranslations('workStatus.resources');
  if (ports.length === 0) return null;
  const all = ports.join(' ');
  return (
    <span title={all} data-testid="monitor-more-ports" className="font-sans text-label font-normal text-[color:var(--color-text-secondary)]">
      <span aria-hidden>{t('morePorts', { count: ports.length })}</span>
      <span className="sr-only">{all}</span>
    </span>
  );
}
