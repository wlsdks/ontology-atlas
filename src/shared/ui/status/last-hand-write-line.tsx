import { cn } from '@/shared/lib/cn';

import { controlClass } from '../control-class';
import { CloseButton } from '../controls/close-button';

/**
 * The last write a person made by hand, with its Undo, on a screen where nothing else stands for it
 * any more (a removed document has no panel, a toast is gone). It stays until the write is undone or
 * replaced, or the person closes it, which gives the Undo up.
 */
export function LastHandWriteLine({ label, what, undoLabel, closeLabel, onUndo, onLetGo, className }: {
  label: string;
  what: string;
  undoLabel: string;
  closeLabel: string;
  onUndo: () => void;
  onLetGo: () => void;
  className?: string;
}) {
  return (
    <div role="status" data-testid="last-hand-write" className={cn('flex w-fit min-w-0 max-w-full items-center gap-x-2 text-label leading-label text-[color:var(--color-text-secondary)]', className)}>
      <span className="flex-none text-[color:var(--color-text-tertiary)]">{label}</span>
      <span title={what} className="min-w-0 truncate">{what}</span>
      <button type="button" data-testid="last-hand-write-undo" onClick={onUndo} className={cn(controlClass({ shape: 'link', size: 'sm', tone: 'accent' }), 'flex-none')}>
        {undoLabel}
      </button>
      <CloseButton label={closeLabel} onClick={onLetGo} data-testid="last-hand-write-close" />
    </div>
  );
}
