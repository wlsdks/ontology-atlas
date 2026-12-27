import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { NewTaskSetting } from '@/shared/contract/new-tasks';
import { cn } from '@/shared/lib/cn';
import { requestSettingsOpen } from '@/shared/lib/keyboard/surface-requests';
import { keepForNewTasks } from '@/shared/lib/started-work/new-task-choices';
import { Button } from '@/shared/ui/controls/button';
import { IconButton } from '@/shared/ui/controls/controls';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

export interface KeepOfferProps {
  project: { path: string; name: string };
  /** What the press keeps for every new task of the project. */
  setting: NewTaskSetting;
  /** Whether it differs from what is kept now. */
  isNew: boolean;
  /** The setting's row in Settings. */
  settingId: string;
  /** The prefix it offers to keep, which its words then name with the project. */
  prefix?: string;
  /** Which press did nothing; `null` as the next one makes that old. */
  onNotKept: (what: 'notKept' | 'notUndone' | null) => void;
  className?: string;
}

/**
 * Right of a field that was changed for one task: one press keeps the value for the project, and the same
 * place then says so, with the way back. Key it by the field's value, so another value starts anew.
 */
export function KeepOffer({ project, setting, isNew, settingId, prefix, onNotKept, className }: KeepOfferProps) {
  const t = useTranslations('workStatus.startWork.keep');
  const account = useTranslations('workStatus.taskAccount');
  const [undo, setUndo] = useState<string | null>(null);
  const [isPressed, setIsPressed] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const wasPressed = useRef(false);

  // The button that was pressed gives way to its counterpart, which takes the focus it held.
  useEffect(() => {
    if (isPressed || !wasPressed.current) return;
    wasPressed.current = false;
    if (document.activeElement === document.body || document.activeElement === null) button.current?.focus({ preventScroll: true });
  }, [isPressed]);

  const press = async (asked: NewTaskSetting) => {
    if (isPressed) return;
    wasPressed.current = true;
    setIsPressed(true);
    onNotKept(null);
    const told = await keepForNewTasks(project.path, asked);
    if (told.kind === 'not-kept') onNotKept(asked.kind === 'undo' ? 'notUndone' : 'notKept');
    else setUndo(asked.kind === 'undo' ? null : told.undo);
    setIsPressed(false);
  };

  const named = {
    project: (chunks: ReactNode) => <span className="min-w-0 truncate" title={project.name}>{chunks}</span>,
    prefix: (chunks: ReactNode) => <span className="flex-none font-terminal">{chunks}</span>,
  };
  if (undo !== null) {
    return (
      <div key="kept" role="status" data-testid="work-box-kept" className={cn('motion-swap-in flex min-w-0 items-center gap-2', className)}>
        <span className="flex min-w-0 whitespace-pre text-[color:var(--color-text-primary)]">{prefix === undefined ? t.rich('done', { name: project.name, project: named.project }) : t.rich('donePrefix', { name: project.name, text: prefix, ...named })}</span>
        <Button ref={button} variant="ghost" size="xs" className="flex-none" data-testid="work-box-keep-undo" onClick={() => void press({ kind: 'undo', id: undo })}>{t('undo')}</Button>
        {/* Its glyph, not its empty edge, ends where the offer of another row ends. */}
        <IconButton size="md" className="-ml-2 -mr-1.75 flex-none" label={t('open')} data-testid="work-box-keep-open" onClick={() => requestSettingsOpen({ settingId })}>
          <AtlasIcon name="settings" size={ICON_SIZE.md} />
        </IconButton>
      </div>
    );
  }
  if (!isNew && !isPressed) return null;
  return (
    <Button key="offer" ref={button} variant="outline" size="xs" data-testid="work-box-keep" className={cn('motion-swap-in min-w-0', className)} onClick={() => void press(setting)}>
      <span className="flex min-w-0 whitespace-pre">{prefix === undefined ? account('keep') : t.rich('prefix', { name: project.name, text: prefix, ...named })}</span>
    </Button>
  );
}
