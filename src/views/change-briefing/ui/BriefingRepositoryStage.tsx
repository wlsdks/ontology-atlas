import { useTranslations } from 'use-intl';
import { FolderGit2 } from 'lucide-react';

import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { Button, PREVIEW_STAGE_LINK_CLASS, PreviewStage } from '@/shared/ui';
import { CompactCopyButton } from '@/shared/ui/controls/compact-copy-button';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { gitInitCommand, plainFolderPath } from '../model/git-init-command';

const folderName = (path: string | null | undefined) => path?.split(/[/\\]/).filter(Boolean).at(-1);

/**
 * Merge history before it can read a repository: none is connected, the connected one is not
 * granted on this Mac, or the project above an Atlas-made folder has no Git yet. Choosing a
 * repository in the picker grants it and the page reads it; Git is started by the person.
 */
export function BriefingRepositoryStage({ onChoose, ungrantedRoot, untrackedProject, onChooseOther }: {
  onChoose: () => void;
  /** The repository this ontology folder reads, when this Mac has not granted it. */
  ungrantedRoot?: string;
  /** The project above an Atlas-made folder when Git tracks none of it. */
  untrackedProject?: string | null;
  onChooseOther?: () => void;
}) {
  const t = useTranslations('gitBriefing');
  const preview = useTranslations('previewStage');
  const reduced = usePrefersReducedMotion();
  const name = folderName(ungrantedRoot);
  const untrackedPath = !name && untrackedProject ? plainFolderPath(untrackedProject) : null;
  if (untrackedPath) {
    const untracked = { name: folderName(untrackedPath) ?? untrackedPath, path: untrackedPath };
    const command = gitInitCommand(untrackedPath);
    return <div data-testid="briefing-stage" data-briefing-state="untracked-project" data-reduced-motion={reduced} className="flex flex-1 flex-col">
      <PreviewStage
        copy={preview}
        specimen="merge"
        folder={untracked}
        title={t('untrackedTitle')}
        body={t('untrackedBody', { name: untracked.name })}
        action={<GitInitCommand command={command ?? 'git init'} />}
        note={command ? t('untrackedNote') : t('untrackedNoteInFolder', { name: untracked.name })}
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

/** The command line the person copies into their terminal; Atlas never runs it. */
function GitInitCommand({ command }: { command: string }) {
  const t = useTranslations('gitBriefing');
  const { state, copy } = useCopyFeedback();
  return <div data-testid="briefing-git-init" className="flex w-full min-w-0 max-w-[32.5rem] items-center gap-2 rounded-chip border border-[color:var(--color-border-soft)] bg-[color:var(--color-canvas)] py-1 pr-1 pl-3 text-left">
    <span className="sr-only">{t('untrackedCommand')}</span>
    <code className="min-w-0 flex-1 truncate font-mono text-body leading-body text-[color:var(--color-text-primary)]" title={command}>
      <span aria-hidden className="text-[color:var(--color-text-quaternary)]">$ </span>
      {command}
    </code>
    <CompactCopyButton state={state} copied={state === 'copied'} label={t('copyCommand')} ariaLabel={t('copyCommandName')} onClick={() => void copy(command)} />
  </div>;
}
