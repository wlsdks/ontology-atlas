import type { useTranslations } from 'use-intl';
import { controlClass } from '@/shared/ui/control-class';
import type { FolderFold } from '../model/use-folded-folders';

/** The row under the first five folders: how many there are, and one press to see them all or fold them again. */
export function ShowAllFolders({ fold, className, t }: { fold: FolderFold; className?: string; t: ReturnType<typeof useTranslations> }) {
  return (
    <button
      type="button"
      data-testid="recent-vault-show-all"
      aria-expanded={fold.allShown}
      onClick={fold.toggle}
      className={controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong', className: `text-label tabular-nums ${className ?? ''}` })}
    >
      {fold.allShown ? t('showFewer') : t('showAll', { count: fold.count })}
    </button>
  );
}
