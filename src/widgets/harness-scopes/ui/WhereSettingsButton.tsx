import { useTranslations } from 'use-intl';
import { CircleHelp } from 'lucide-react';

import { Button } from '@/shared/ui';
import { ACTIONS_AS_ICONS } from '@/shared/ui/layout/page-header-bar';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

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
      <span className={ACTIONS_AS_ICONS.words}>{t('scopes.open')}</span>
    </Button>
  );
}
