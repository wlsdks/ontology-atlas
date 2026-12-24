import { ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { Chip } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** The row shows what runs, whole; `children` are what it would be given, the rest of what the press allows. */
export function WaitingHere({
  children,
  changed,
  mayAllow,
  onAllow,
  testIdPrefix,
}: {
  children: ReactNode;
  changed: boolean;
  /** Allowing switches the server on, so it waits for what its switch waits for. */
  mayAllow: boolean;
  onAllow: () => void;
  testIdPrefix: string;
}) {
  const t = useTranslations('connectors');
  return (
    <div
      data-testid={`${testIdPrefix}-item-waiting`}
      data-waiting-changed={changed ? 'true' : 'false'}
      className="mt-2 border-t border-[color:var(--color-border-soft)] pt-2"
    >
      <p role="status" className="text-label leading-prose text-[color:var(--color-status-warning)]">
        {changed ? t('waitingChanged') : t('waitingHere')}
      </p>
      {children}
      <Chip
        data-testid={`${testIdPrefix}-item-allow`}
        hoverSurface="lift"
        className="mt-2"
        disabled={!mayAllow}
        onClick={onAllow}
      >
        <ShieldCheck size={ICON_SIZE.sm} aria-hidden />
        {t('allowHere')}
      </Chip>
    </div>
  );
}
