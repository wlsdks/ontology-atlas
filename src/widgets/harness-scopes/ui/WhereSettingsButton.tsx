import { useTranslations } from 'use-intl';
import { CircleHelp } from 'lucide-react';

import { Button } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/**
 * A Harness header action's label: hidden, still read aloud, while the Harness frame
 * (`@container/harness`) is under 72rem, so the tabs keep their room in a narrow window.
 */
export const HEADER_ACTION_LABEL = 'max-sm:sr-only @max-[72rem]/harness:sr-only' as const;

/** Opens "Where settings live" from the page header. */
export function WhereSettingsButton({ onClick }: { onClick: () => void }) {
  const t = useTranslations('harness');
  return (
    <Button
      variant="ghost"
      size="sm"
      data-testid="where-settings-open"
      className="border-[color:var(--color-border-soft)] text-[color:var(--color-text-secondary)]"
      title={t('scopes.open')}
      onClick={onClick}
    >
      <CircleHelp size={ICON_SIZE.sm} aria-hidden />
      <span className={HEADER_ACTION_LABEL}>{t('scopes.open')}</span>
    </Button>
  );
}
