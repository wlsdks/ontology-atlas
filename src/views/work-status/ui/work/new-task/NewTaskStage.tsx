import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { homeShort } from '@/shared/lib/work-status/home-short';
import { folderName } from '@/shared/lib/work-status/work-tracks';
import { Button } from '@/shared/ui';

/** A new task: where it starts, the box, and under it what others have changed there and not committed. */
export function NewTaskStage({ root, hasSeveralProjects, onChooseFolder, box, changed }: { root: string; /** The box asks which of them, so no folder is named over it. */ hasSeveralProjects: boolean; onChooseFolder: () => void; box: ReactNode; changed: ReactNode }) {
  const t = useTranslations('workStatus.startWork');
  const folder = useTranslations('codeFolder');
  return (
    // From the top and not the middle, so the box stands where it is as files arrive or its options open.
    <section aria-label={t('new')} data-testid="work-new-task" className="min-h-0 min-w-0 flex-1 overflow-y-auto px-6 pb-6 pt-[clamp(3rem,14vh,8.5rem)]">
      <div className="mx-auto max-w-170">
        {hasSeveralProjects ? null : (
          <div className="flex items-baseline gap-2.5 pb-3">
            {root === '' ? null : (
              <>
                <h3 className="min-w-0 max-w-3/5 flex-none truncate text-title leading-title tracking-title font-[var(--font-weight-emphasis)]" title={folderName(root)}>{folderName(root)}</h3>
                <span className="min-w-0 truncate font-terminal text-code leading-code text-[color:var(--color-text-tertiary)]" title={root}>{homeShort(root)}</span>
              </>
            )}
            <Button size="sm" variant="ghost" data-testid="work-status-choose" className="-mr-3.75 ml-auto flex-none" onClick={onChooseFolder}>{folder(root === '' ? 'pickerTitle' : 'chooseOther')}</Button>
          </div>
        )}
        {box}
        {changed}
      </div>
    </section>
  );
}
