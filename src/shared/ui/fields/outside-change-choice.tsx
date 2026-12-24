import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui/controls/button';

/**
 * What a form says once its document changed under the words in it (`useWordsOverFile`), with the way
 * to the document's text and back. The form's own Save says it saves over it (`useSaveOverLabel`); a
 * field without one passes `inPlace`, which puts both ways to end here.
 */
export function OutsideChangeChoice({ hasClash, isAside, onShowFile, onBackToMine, inPlace, className }: {
  hasClash: boolean;
  isAside: boolean;
  onShowFile: () => void;
  onBackToMine: () => void;
  inPlace?: { isSaving: boolean; onKeepMine: () => void; onDropMine: () => void };
  className?: string;
}) {
  const t = useTranslations('vaultWidgets.editor');
  if (!hasClash && !isAside) return null;
  return (
    <div data-testid="outside-change-choice" className={cn('flex flex-wrap items-center gap-x-3 gap-y-1.5 break-keep text-label leading-label text-[color:var(--color-text-secondary)]', className)}>
      <p role="status">{t(hasClash ? 'saveConflict' : 'conflictFileShown')}</p>
      <Button variant="outline" size="sm" onClick={hasClash ? onShowFile : onBackToMine}>
        {t(hasClash ? 'conflictTakeFile' : 'conflictBackToMine')}
      </Button>
      {inPlace && hasClash ? (
        <Button variant="primary" size="sm" busy={inPlace.isSaving} onClick={inPlace.onKeepMine}>
          {t('conflictKeepMine')}
        </Button>
      ) : inPlace ? (
        <Button variant="ghost" size="sm" onClick={inPlace.onDropMine}>
          {t('asideDiscard')}
        </Button>
      ) : null}
    </div>
  );
}

/** The word on Save: over a document that changed, it says whose words it saves. */
export function useSaveOverLabel(hasClash: boolean, save: string): string {
  const t = useTranslations('vaultWidgets.editor');
  return hasClash ? t('conflictKeepMine') : save;
}
