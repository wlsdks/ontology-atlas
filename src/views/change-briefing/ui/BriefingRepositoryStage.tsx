import { useTranslations } from 'use-intl';
import { FolderCode, FolderGit2 } from 'lucide-react';

import type { VaultDoc } from '@/entities/docs-vault';
import { useCodeFolderOffer } from '@/features/project-source-binding';
import { useOntologyInsight } from '@/features/vault-ontology';
import type { TurnWait } from '@/shared/lib/git/repository/turn-wait';
import { folderName } from '@/shared/lib/work-status/work-tracks';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { Button, CONNECT_STAGE_LINK_CLASS, ConnectStage } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { plainFolderPath } from '../model/plain-folder-path';

const NO_NODES: NonNullable<ReturnType<typeof useOntologyInsight>['insight']>['nodes'] = [];

/** The press that starts Git in the untracked project (`useStartProjectGit`). */
export interface StartProjectGit {
  start: () => Promise<void>;
  running: boolean;
  /** The change of Atlas it waits for. */
  behind: TurnWait['behind'] | null;
  error: string | null;
}

/**
 * Merge history before it can read a repository: none is connected, the connected one is not
 * granted on this Mac, or the project above an Atlas-made folder has no Git yet. An open project
 * connects its code folder here for every screen, the folder's own repository first; without one,
 * the folder picked is read on this page alone. Git starts only on the person's press.
 */
export function BriefingRepositoryStage({ vaultHandle, projectSlug, docs, onConnected, onChoose, ungrantedRoot, newerGrants = false, untrackedProject, startGit, onChooseOther }: {
  vaultHandle: FileSystemDirectoryHandle | null;
  /** The name the project's connection is recorded under, or null with no project. */
  projectSlug: string | null;
  docs: readonly VaultDoc[];
  onConnected: () => void;
  onChoose: () => void;
  /** The repository this ontology folder reads, when this Mac has not granted it. */
  ungrantedRoot?: string;
  /** A newer Atlas wrote the grants, so choosing the folder holds until Atlas quits. */
  newerGrants?: boolean;
  /** The project above an Atlas-made folder when Git tracks none of it. */
  untrackedProject?: string | null;
  startGit?: StartProjectGit;
  onChooseOther?: () => void;
}) {
  const t = useTranslations('gitBriefing');
  const connect = useTranslations('codeFolder');
  const git = useTranslations('atlasGit');
  const reduced = usePrefersReducedMotion();
  const { insight } = useOntologyInsight();
  const { offer, loading } = useCodeFolderOffer({ vaultHandle, projectSlugs: ungrantedRoot || !projectSlug ? [] : [projectSlug], docs, nodes: insight?.nodes ?? NO_NODES, onConnected });
  const untrackedPath = !ungrantedRoot && untrackedProject ? plainFolderPath(untrackedProject) : null;
  if (untrackedPath && startGit) {
    const untracked = { name: folderName(untrackedPath), path: untrackedPath };
    return <div data-testid="briefing-stage" data-briefing-state="untracked-project" data-reduced-motion={reduced} className="flex flex-1 flex-col">
      <ConnectStage
        folder={untracked}
        title={t('untrackedTitle')}
        body={t('untrackedBody', { name: untracked.name })}
        action={<Button size="lg" data-testid="briefing-git-init" busy={startGit.running} busyLabel={t('startingGit')} onClick={() => void startGit.start()}>
          <FolderGit2 size={ICON_SIZE.lg} aria-hidden />
          {t('startGitIn', { name: untracked.name })}
        </Button>}
        note={startGit.error
          ? <span role="alert" className="text-[color:var(--color-danger-text)]">{startGit.error}</span>
          : startGit.behind !== null
            ? <span role="status">{git('turnWait', { behind: startGit.behind })}</span>
            : t('startGitNote', { name: untracked.name })}
        link={<button type="button" className={CONNECT_STAGE_LINK_CLASS} onClick={offer?.pick ?? onChoose}>{connect('chooseOther')}</button>}
      />
    </div>;
  }
  if (ungrantedRoot) {
    const name = folderName(ungrantedRoot);
    return <div data-testid="briefing-stage" data-briefing-state="ungranted" data-reduced-motion={reduced} className="flex flex-1 flex-col">
      <ConnectStage
        folder={{ name, path: ungrantedRoot }}
        title={t('startTitle')}
        body={t(newerGrants ? 'startUngrantedNewerBody' : 'startUngrantedBody', { name })}
        action={<Button size="lg" data-briefing-choose onClick={onChoose}>
          <FolderGit2 size={ICON_SIZE.lg} aria-hidden />
          {t('chooseNamed', { name })}
        </Button>}
        link={onChooseOther ? <button type="button" className={CONNECT_STAGE_LINK_CLASS} onClick={onChooseOther}>{connect('chooseOther')}</button> : undefined}
      />
    </div>;
  }
  return <div data-testid="briefing-stage" data-briefing-state="no-repository" data-reduced-motion={reduced} className="flex flex-1 flex-col">
    <ConnectStage
      folder={offer?.folder}
      reserveFolderLine={projectSlug !== null}
      title={t('startTitle')}
      body={t('startBody')}
      action={offer?.action ?? <Button size="lg" data-briefing-choose className={loading ? 'invisible' : undefined} onClick={onChoose}>
        <FolderCode size={ICON_SIZE.lg} aria-hidden />
        {connect('connect')}
      </Button>}
      link={offer?.link}
      note={offer?.note}
    />
  </div>;
}
