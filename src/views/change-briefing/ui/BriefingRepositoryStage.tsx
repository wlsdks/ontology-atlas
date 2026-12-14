import type { ReactNode } from 'react';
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

/** The stage's words and its one press, in whichever form the page gives it room for. */
interface StageParts {
  state: 'untracked-project' | 'ungranted' | 'no-repository';
  folder?: { name: string; path: string };
  title: string;
  body: string;
  action: ReactNode;
  note?: ReactNode;
  link?: ReactNode;
}

/**
 * Below To recheck the stage is a section that follows it, not the page's subject: a section
 * title, its line and a quiet press, with no specimen plate.
 */
function SecondaryStage({ parts, reduced }: { parts: StageParts; reduced: boolean }) {
  return <section data-testid="briefing-stage" data-briefing-state={parts.state} data-briefing-stage-form="secondary" data-reduced-motion={reduced} aria-labelledby="briefing-stage-title" className="space-y-3">
    <h2 id="briefing-stage-title" className="text-title font-[var(--font-weight-strong)]">{parts.title}</h2>
    {parts.folder ? <p data-preview-folder className="flex min-w-0 items-center gap-2">
      <FolderGit2 size={ICON_SIZE.sm} aria-hidden className="shrink-0 text-[color:var(--color-text-secondary)]" />
      <span className="shrink-0 text-body leading-body font-[var(--font-weight-emphasis)]">{parts.folder.name}</span>
      <span title={parts.folder.path} className="min-w-0 truncate font-mono text-label leading-label text-[color:var(--color-text-secondary)]">{parts.folder.path}</span>
    </p> : null}
    <p className="max-w-[72ch] text-body leading-body text-[color:var(--color-text-secondary)]">{parts.body}</p>
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      {parts.action}
      {parts.link}
    </div>
    {parts.note ? <div className="text-body leading-body text-[color:var(--color-text-secondary)]">{parts.note}</div> : null}
  </section>;
}

/**
 * Merge history before it can read a repository: none is connected, the connected one is not
 * granted on this Mac, or the project above an Atlas-made folder has no Git yet. Choosing a
 * repository in the picker grants it and the page reads it; Git starts only on the person's press.
 * With To recheck listing rows above it, it is the secondary form; otherwise the page's stage.
 */
export function BriefingRepositoryStage({ onChoose, ungrantedRoot, untrackedProject, startGit, onChooseOther, secondary = false }: {
  onChoose: () => void;
  /** The repository this ontology folder reads, when this Mac has not granted it. */
  ungrantedRoot?: string;
  /** The project above an Atlas-made folder when Git tracks none of it. */
  untrackedProject?: string | null;
  startGit?: StartProjectGit;
  onChooseOther?: () => void;
  /** To recheck lists rows above: the stage follows them instead of taking the page. */
  secondary?: boolean;
}) {
  const t = useTranslations('gitBriefing');
  const preview = useTranslations('previewStage');
  const reduced = usePrefersReducedMotion();
  const name = folderName(ungrantedRoot);
  const untrackedPath = !name && untrackedProject ? plainFolderPath(untrackedProject) : null;
  if (untrackedPath && startGit) {
    const untracked = { name: folderName(untrackedPath) ?? untrackedPath, path: untrackedPath };
    if (secondary) return <SecondaryStage reduced={reduced} parts={{
      state: 'untracked-project',
      folder: untracked,
      title: t('untrackedTitle'),
      body: t('untrackedBody', { name: untracked.name }),
      action: <Button variant="outline" data-testid="briefing-git-init" disabled={startGit.running} onClick={() => void startGit.start()}>
        <FolderGit2 size={ICON_SIZE.sm} aria-hidden />
        {startGit.running ? t('startingGit') : t('startGitIn', { name: untracked.name })}
      </Button>,
      note: startGit.error ? <span role="alert" className="text-[color:var(--color-danger-text)]">{startGit.error}</span> : t('startGitNote', { name: untracked.name }),
      link: <button type="button" className={PREVIEW_STAGE_LINK_CLASS} onClick={onChoose}>{t('connectOtherRepository')}</button>,
    }} />;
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
  if (secondary) return <SecondaryStage reduced={reduced} parts={{
    state: name ? 'ungranted' : 'no-repository',
    folder: ungrantedRoot && name ? { name, path: ungrantedRoot } : undefined,
    title: t('startTitle'),
    body: name ? t('startUngrantedBody', { name }) : t('startBody'),
    action: <Button variant="outline" data-briefing-choose onClick={onChoose}>
      <FolderGit2 size={ICON_SIZE.sm} aria-hidden />
      {name ? t('chooseNamed', { name }) : t('connectRepository')}
    </Button>,
    link: name && onChooseOther ? <button type="button" className={PREVIEW_STAGE_LINK_CLASS} onClick={onChooseOther}>{t('connectOtherRepository')}</button> : undefined,
  }} />;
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
