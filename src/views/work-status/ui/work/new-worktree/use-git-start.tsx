import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { useFailureLookup } from '@/shared/lib/failures/use-failure-sentence';
import { gitErrorMessage, gitInit } from '@/shared/lib/git/tauri-git';
import { Button } from '@/shared/ui';

import type { WorktreeForm } from './use-worktree-form';

/** The press that makes a repository of the form's folder: `git init` alone, never without the press. */
export function useGitStart({ place, askAgain }: Pick<WorktreeForm, 'place' | 'askAgain'>) {
  const t = useTranslations('atlasGit');
  const lookup = useFailureLookup();
  const [running, setRunning] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ place: string; says: string } | null>(null);

  async function begin(folder: string) {
    setRunning(folder);
    setFailed(null);
    try {
      await gitInit(folder);
      askAgain();
    } catch (error) {
      setFailed({ place: folder, says: gitErrorMessage(error, lookup) });
    } finally {
      setRunning(null);
    }
  }

  return {
    fault: failed !== null && failed.place === place ? failed.says : undefined,
    button: place === null ? undefined : (
      <Button size="xs" variant="outline" data-testid="new-worktree-git-start" className="flex-none" disabled={running !== null} onClick={() => void begin(place)}>{t('initButton')}</Button>
    ),
  };
}
