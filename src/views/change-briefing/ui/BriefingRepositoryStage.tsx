import { useTranslations } from 'use-intl';
import { FolderGit2 } from 'lucide-react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { Button, PREVIEW_STAGE_LINK_CLASS, PreviewStage } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { plainFolderPath } from '../model/plain-folder-path';

const folderName = (path: string | null | undefined) => path?.split(/[/\\]/).filter(Boolean).at(-1);

/** The press that starts Git in the untracked project (`useStartProjectGit`). */
export interface StartProjectGit {
  start: () => Promise<void>;
  running: boolean;
  error: string | null;
}

/**
 * Merge history before it can read a repository: none is connected, the connected one is not
 * granted on this Mac, or the project above an Atlas-made folder has no Git yet. Choosing a
 * repository in the picker grants it and the page reads it; Git starts only on the person's press.
 */
export function BriefingRepositoryStage({ onChoose, ungrantedRoot, untrackedProject, startGit, onChooseOther }: {
  onChoose: () => void;
  /** The repository this ontology folder reads, when this Mac has not granted it. */
  ungrantedRoot?: string;
  /** The project above an Atlas-made folder when Git tracks none of it. */
  untrackedProject?: string | null;
  startGit?: StartProjectGit;
  onChooseOther?: () => void;
}) {
  const t = useTranslations('gitBriefing');
  const preview = useTranslations('previewStage');
  const reduced = usePrefersReducedMotion();
  const name = folderName(ungrantedRoot);
  const untrackedPath = !name && untrackedProject ? plainFolderPath(untrackedProject) : null;
  if (untrackedPath && startGit) {
    const untracked = { name: folderName(untrackedPath) ?? untrackedPath, path: untrackedPath };
    return <div data-testid="briefing-stage" data-briefing-state="untracked-project" data-reduced-motion={reduced} className="flex flex-1 flex-col">
      <PreviewStage
        copy={preview}
        specimen="merge"
        folder={untracked}
        title={t('untrackedTitle')}
        body={t('untrackedBody', { name: untracked.name })}
        action={<Button size="lg" data-testid="briefing-git-init" disabled={startGit.running} onClick={() => void startGit.start()}>
          <FolderGit2 size={ICON_SIZE.lg} aria-hidden />
          {startGit.running ? t('startingGit') : t('startGitIn', { name: untracked.name })}
        </Button>}
        note={startGit.error
          ? <span role="alert" className="text-[color:var(--color-danger-text)]">{startGit.error}</span>
          : t('startGitNote', { name: untracked.name })}
        link={<button type="button" className={PREVIEW_STAGE_LINK_CLASS} onClick={onChoose}>{t('connectOtherRepository')}</button>}
      />
    </div>;
  }
  return <div data-testid="briefing-stage" data-briefing-state={name ? 'ungranted' : 'no-repository'} data-reduced-motion={reduced} className="flex flex-1 flex-col">
    <PreviewStage
      copy={preview}
      specimen="merge"
      folder={ungrantedRoot && name ? { name, path: ungrantedRoot } : undefined}
      title={t('startTitle')}
      body={name ? t('startUngrantedBody', { name }) : t('startBody')}
      action={<Button size="lg" data-briefing-choose onClick={onChoose}>
        <FolderGit2 size={ICON_SIZE.lg} aria-hidden />
        {name ? t('chooseNamed', { name }) : t('connectRepository')}
      </Button>}
      link={name && onChooseOther ? <button type="button" className={PREVIEW_STAGE_LINK_CLASS} onClick={onChooseOther}>{t('connectOtherRepository')}</button> : undefined}
    />
  </div>;
}
