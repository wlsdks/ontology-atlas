import { X } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { IconButton } from '@/shared/ui/controls/controls';

import { NAME_CLASS } from '../head/TaskHead';

/** What stands in a task's place, and the press that brings the task back. */
export function PlaceName({ name, onClose }: { name: string; onClose: () => void }) {
  const t = useTranslations('workStatus.startWork');
  return (
    <span className="flex flex-none items-center gap-1">
      <h2 className={cn(NAME_CLASS, 'flex min-w-0 items-center')}>{name}</h2>
      <IconButton label={t('closePlace')} data-testid="work-place-close" size="md" tone="muted" hoverInk="strong" onClick={onClose}><X aria-hidden className="size-4" strokeWidth={1.75} /></IconButton>
    </span>
  );
}
