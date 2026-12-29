import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { FolderCode, ShieldCheck } from 'lucide-react';
import { useLocale, useTranslations } from 'use-intl';

import type { VaultDoc } from '@/entities/docs-vault';
import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';
import { folderName } from '@/shared/lib/work-status/work-tracks';
import { Button, CONNECT_STAGE_LINK_CLASS } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { cn } from '@/shared/lib/cn';

import { projectsOfCode } from '../lib/projects-of-code';
import type { ProjectSourceRuntime } from '@/shared/lib/project-source/project-source-runtime';
import { useConnectFolder } from '@/shared/lib/project-source/use-connect-folder';
import { projectNameOf, projectSlugsOfDocs, useProjectSourceModel } from '../model/use-project-source-model';

/** What a stage draws to connect the project's code folder: the folder found, its press and the way to another. */
export interface CodeFolderOffer {
  /** The repository the open folder lies in, offered first. */
  folder: { name: string; path: string; testId: string } | undefined;
  action: ReactNode;
  link: ReactNode;
  note: ReactNode;
  /** The connection failed, or the recorded folder cannot be read: what `note` then says. */
  trouble: ReactNode | null;
  /** The repository around the open folder is still being looked for, so nothing yet says there is none. */
  isLooking: boolean;
  /** Opens the folder picker, for a stage whose own action is another press. */
  pick: () => void;
}

/** Where the connection is written, and that nothing leaves. */
export function CodeFolderNote() {
  const t = useTranslations('codeFolder');
  return <><ShieldCheck size={ICON_SIZE.md} aria-hidden className="shrink-0" />{t('note')}</>;
}

/**
 * The way out beside a retry or a grant, for a stage whose connected folder cannot be read: the
 * folder at `rootPath`, or the one then picked, becomes the project's connection for every screen.
 */
export function ConnectAnotherFolder({ vaultHandle, projectSlug, docs, nodes, rootPath, onConnected, runtime, className, children }: {
  vaultHandle: FileSystemDirectoryHandle;
  projectSlug: string;
  docs: readonly VaultDoc[];
  nodes: readonly KnowledgeGraphNode[];
  rootPath?: string;
  onConnected: () => void;
  runtime?: ProjectSourceRuntime;
  className: string;
  children: ReactNode;
}) {
  const t = useTranslations('codeFolder');
  const { connect, busy, failed } = useConnectFolder({ vaultHandle, docs, nodes, pickerTitle: t('pickerTitle'), runtime });
  const press = async () => { if (await connect(projectSlug, rootPath)) onConnected(); };
  return <>
    <button type="button" className={className} disabled={busy} data-testid="code-folder-another" onClick={() => void press()}>{children}</button>
    {failed ? <span role="alert" data-testid="code-folder-error" className="text-body text-[color:var(--color-danger-text)]">{t('failed')}</span> : null}
  </>;
}

/**
 * The one way a screen without code connects the code folder: it writes the project's own
 * connection, the one the map, Harness, Review and Running read, so no screen keeps its own answer.
 * With several projects the press names the one it connects, and where nothing tells whose code the
 * folder is, one press each asks. `null` while the project has nothing to connect here (no folder or
 * project open, a folder already connected, or a record that cannot be read), and the screen draws
 * its own way in. A recorded folder that is gone is no connection: the offer stands, and its note
 * names the folder.
 */
export function useCodeFolderOffer({ vaultHandle, projectSlugs, docs, nodes, onConnected, runtime, size = 'lg' }: {
  size?: 'md' | 'lg';
  vaultHandle: FileSystemDirectoryHandle | null;
  /** The projects the folder may be connected to; none leaves the screen its own way in. */
  projectSlugs: readonly string[];
  docs: readonly VaultDoc[];
  nodes: readonly KnowledgeGraphNode[];
  onConnected: () => void;
  runtime?: ProjectSourceRuntime;
}): { offer: CodeFolderOffer | null; loading: boolean; connections: number } {
  const t = useTranslations('codeFolder');
  const locale = useLocale();
  const slugKey = projectSlugs.join('\0');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the key holds every slug of the list
  const projects = useMemo(() => projectsOfCode(projectSlugs, nodes, docs), [slugKey, nodes, docs]);
  const isAsked = projects.length > 1;
  const source = useProjectSourceModel({ projectSlug: projects[0] ?? null, vaultHandle, nodes, docs, pickerTitle: t('pickerTitle'), runtime });
  const chosen = useConnectFolder({ vaultHandle, docs, nodes, pickerTitle: t('pickerTitle'), runtime });
  /** A folder picked before the project was, while several are asked about. */
  const [picked, setPicked] = useState<string | null>(null);
  const connections = source.view?.bindingCardinality ?? 0;
  const connected = connections > 0 && !source.unreadFolder;
  // Told only of a connection made while the stage stood: one already there on arrival did not end
  // the stage, and telling again would read the same answer in a loop.
  const stoodEmpty = useRef(false);
  const read = source.view !== null;
  useEffect(() => {
    if (!read) return;
    if (!connected) stoodEmpty.current = true;
    else if (stoodEmpty.current) {
      stoodEmpty.current = false;
      onConnected();
    }
  }, [read, connected, onConnected]);

  if (!source.canRunSourceAction || source.view?.nextAction.id !== 'connect_source') {
    return { offer: null, loading: source.loading, connections };
  }
  const found = source.proposalSettled ? source.proposedRoot?.rootPath ?? null : null;
  const folder = (isAsked ? picked : null) ?? found;
  const busy = source.busy || chosen.busy;
  const pick = () => { void source.runNextAction(); };
  const pickFirst = async () => {
    const folderPicked = await chosen.pick();
    if (folderPicked) setPicked(folderPicked);
  };
  const connectTo = async (project: string) => { if (await chosen.connect(project, folder)) onConnected(); };
  const named = projectSlugsOfDocs(docs).length > 1 ? projectNameOf(projects[0]!, docs, locale) : null;
  const icon = <FolderCode size={ICON_SIZE.lg} aria-hidden />;
  const question = t(folder ? 'whose' : 'whichProject');
  const action = isAsked
    ? <div role="group" aria-label={question} data-testid="code-folder-whose" className={cn('flex flex-col items-center gap-3', !source.proposalSettled && 'invisible')}>
        <p aria-hidden className="text-body leading-body text-[color:var(--color-text-secondary)]">{question}</p>
        <div className="flex flex-wrap justify-center gap-2">
          {projects.map((project) => (
            <Button key={project} variant="outline" size={size} className="max-w-full" disabled={busy || !source.proposalSettled} onClick={() => void connectTo(project)}>
              <span className="min-w-0 truncate">{projectNameOf(project, docs, locale)}</span>
            </Button>
          ))}
        </div>
      </div>
    : found
      ? <Button variant="primary" size={size} className="max-w-full" busy={busy} data-testid="code-folder-use" onClick={() => { void source.runNextAction({ rootPath: found }); }}>
          {icon}
          <span className="min-w-0 truncate">{named ? t('connectNamed', { project: named }) : t('useThis')}</span>
        </Button>
      : <Button variant="primary" size={size} className={cn(!source.proposalSettled && 'invisible')} busy={busy} disabled={!source.proposalSettled} data-testid="code-folder-pick" onClick={pick}>
          {icon}
          {named ? t('chooseNamed', { project: named }) : t('connect')}
        </Button>;
  const trouble = source.error || chosen.failed
    ? <span role="alert" data-testid="code-folder-error" data-failure-code={source.error ?? 'measurement_failed'} className="text-[color:var(--color-danger-text)]">{t('failed')}</span>
    : source.unreadFolder
      ? <span role="status" data-testid="code-folder-unread" className="min-w-0 [overflow-wrap:anywhere]">
          {t(source.view.topGap?.id === 'source_gone' ? 'gone' : 'unreadable', { path: source.unreadFolder })}
        </span>
      : null;
  return {
    loading: false,
    connections,
    offer: {
      pick,
      isLooking: !source.proposalSettled,
      trouble,
      folder: folder ? { name: folderName(folder), path: folder, testId: 'code-folder-found' } : undefined,
      action,
      link: folder
        ? <button type="button" className={CONNECT_STAGE_LINK_CLASS} disabled={busy} data-testid="code-folder-pick" onClick={isAsked ? () => void pickFirst() : pick}>{t('chooseOther')}</button>
        : undefined,
      note: trouble ?? <CodeFolderNote />,
    },
  };
}
