import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';

/** Opens the rest of a list in place, and closes it. */
export function FoldButton({ behind, isUnfolded, onToggle, testId }: { behind: number; isUnfolded: boolean; onToggle: () => void; testId: string }) {
  const t = useTranslations('thisComputer.cleanUp');
  return (
    <Button size="xs" variant="ghost" data-testid={testId} aria-expanded={isUnfolded} onClick={onToggle} className="-ml-3">
      {isUnfolded ? t('fold') : t('more', { count: behind })}
      <ChevronDown aria-hidden className={cn('size-4', isUnfolded && 'rotate-180')} />
    </Button>
  );
}
