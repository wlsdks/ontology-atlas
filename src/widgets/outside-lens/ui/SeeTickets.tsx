import { useTranslations } from 'use-intl';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { withSearch } from '@/shared/lib/navigation/app-address';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';

export const PRESS = controlClass({ shape: 'chip', size: 'md', scope: 'panel', tone: 'strong', hoverSurface: 'lift', className: 'w-fit' });

/** The way to the tickets behind a line, or to all of them where none is chosen. */
export function SeeTickets({ line }: { line?: string }) {
  const t = useTranslations('topology.outside');
  return <Link {...withSearch(DESTINATION_ADDRESS.tickets, { tab: 'relations', ...(line === undefined ? null : { line }) })} data-testid="outside-lens-see" className={PRESS}>{t('see')}</Link>;
}
