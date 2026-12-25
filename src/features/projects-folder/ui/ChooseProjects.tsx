import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import type { Found, Project } from '@/shared/contract/projects-folder';
import { hostPlatformFrom } from '@/shared/lib/desktop-shell/host-platform';
import { shownName } from '@/shared/lib/projects-folder/shown-name';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';
import { Button } from '@/shared/ui/controls/button';
import { RowDisclosure } from '@/shared/ui/controls/row-disclosure';
import { TextPress } from '@/shared/ui/controls/text-press';
import { Input } from '@/shared/ui/fields/input';

import { arrange, copyOf } from '../model/arrange';
import { isTicked, type Ticks } from '../model/ticks';
import { ProjectsList } from './ProjectsList';
import { useFocusOnMount } from './use-focus-on-mount';

/** From this many rows on, a name is found faster by typing it. */
const FIND_FROM = 12;
/** A look that takes longer than this waits for the disk, and the head says so. */
const LONG_MS = 1200;

export interface ChooseProjectsProps {
  folder: string;
  found: Found;
  isOver: boolean;
  ticks: Ticks;
  onTick: (projects: readonly Project[], isOn: boolean) => void;
  endsChats: boolean;
  failure: string | null;
  onOpen: (paths: readonly string[]) => Promise<void>;
  onAdd: () => void;
  onStop: () => void;
  onShowSettings: () => void;
  onPickAnother: () => void;
}

/** The list between a head and a row of buttons that stay where they are. */
export function ChooseProjects({ folder, found, isOver, ticks, onTick, endsChats, failure, onOpen, onAdd, onStop, onShowSettings, onPickAnother }: ChooseProjectsProps) {
  const t = useTranslations('projects.choose');
  const locale = useLocale();
  const [now] = useState(() => new Date());
  const [query, setQuery] = useState('');
  const [isOpening, setOpening] = useState(false);
  /** The person touched the list while it was read, so its order stays (`arrange`). */
  const [isHeld, setHeld] = useState(false);
  const findRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  useFocusOnMount(rootRef);

  const { projects } = found;
  const arranged = useMemo(() => arrange(found, now.getTime(), isHeld, locale), [found, now, isHeld, locale]);
  const names = useMemo(() => new Map(projects.map((project) => [project.path, project.name])), [projects]);
  const isRowTicked = (project: Project) => isTicked(ticks, project);
  const chosen = projects.filter(isRowTicked);

  const open = async (paths: readonly string[]) => {
    if (isOpening || paths.length === 0) return;
    setOpening(true);
    await onOpen(paths);
    setOpening(false);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement;
    const isTick = target.matches('[data-project-tick]');
    if (event.key === '/' && target !== findRef.current && findRef.current) {
      event.preventDefault();
      findRef.current.focus();
    } else if (event.key === 'Enter' && (isTick || target === findRef.current || target === event.currentTarget)) {
      event.preventDefault();
      void open(chosen.map(({ path }) => path));
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!isTick && target !== findRef.current) return;
      const boxes = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-project-tick]:enabled')];
      const next = boxes[boxes.indexOf(target) + (event.key === 'ArrowDown' ? 1 : -1)] ?? (event.key === 'ArrowUp' ? findRef.current : null);
      if (!next) return;
      event.preventDefault();
      next.focus();
    }
  };

  return (
    <div ref={rootRef} tabIndex={-1} className="flex min-h-0 flex-1 flex-col focus:outline-none" onKeyDown={onKeyDown} onPointerDown={isOver ? undefined : () => setHeld(true)}>
      <div className="px-6 pb-3 pt-5">
        <h2 id="projects-window-title" className="break-keep pr-9 text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">
          {isOver ? t('title', { count: projects.length, folder: shownName(displayFolderPath(folder)) }) : t('soFar', { count: projects.length })}
        </h2>
        <Lead found={found} isOver={isOver} />
        {projects.length >= FIND_FROM ? (
          <Input
            ref={findRef}
            aria-label={t('find')}
            placeholder={t('find')}
            type="search"
            size="lg"
            className="mt-3 w-full"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        ) : null}
      </div>
      <div className="atlas-scroll-quiet min-h-0 flex-1 overflow-y-auto px-6 pb-3" data-testid="projects-window-list">
        <ProjectsList
          arranged={arranged}
          all={projects}
          query={query}
          onClearQuery={() => {
            setQuery('');
            findRef.current?.focus();
          }}
          presses={{
            isTicked: isRowTicked,
            onTick: (of, isOn) => {
              if (!isOver) setHeld(true);
              onTick(of, isOn);
            },
            onOnly: ({ path }) => void open([path]),
            nameAt: (path) => names.get(path) ?? '',
            isLooking: !isOver,
            now,
          }}
        />
        <div className="mt-3 space-y-1">
          {isOver ? <WhatWasNotSeen found={found} onShowSettings={onShowSettings} /> : null}
          <div className="flex flex-wrap gap-x-5">
            {isOver ? null : <TextPress lead onClick={onStop}>{t('stopHere')}</TextPress>}
            <TextPress onClick={onAdd}>{t('add')}</TextPress>
          </div>
          {arranged.kind === 'sorted' ? (
            <HowItWasSorted projects={projects} recent={arranged.recent.length} isRowTicked={isRowTicked} onTick={onTick} />
          ) : null}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-[color:var(--color-divider)] px-6 py-4">
        <div className="min-w-0 flex-[1_1_14rem] break-keep text-label">
          {failure !== null ? <p role="alert" className="text-body text-[color:var(--color-danger-text)]">{failure}</p> : null}
          {endsChats ? <p data-testid="projects-window-ends-chats" className="text-[color:var(--color-text-secondary)]">{t('endsChats')}</p> : null}
          <p className="text-[color:var(--color-text-tertiary)]">{t('untouched')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={onPickAnother} disabled={isOpening}>{t('another')}</Button>
          <Button size="sm" data-testid="projects-window-open" disabled={chosen.length === 0} busy={isOpening} busyLabel={t('opening')} onClick={() => void open(chosen.map(({ path }) => path))}>
            {chosen.length === 0 ? t('none') : t('open', { count: chosen.length })}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** One line under the head: what stands ticked, or that more is still read. */
function Lead({ found, isOver }: { found: Found; isOver: boolean }) {
  const t = useTranslations('projects.choose');
  const [isLong, setLong] = useState(false);
  useTimeout(() => setLong(true), { after: LONG_MS });
  const ticked = found.projects.filter((project) => project.isTicked && project.isHere).length;
  const line = isOver ? (ticked > 0 ? t('lead', { recent: ticked }) : t('leadNone')) : isLong ? t('leadSlow') : t('leadNames');
  return <p role="status" className="mt-1 break-keep text-body text-[color:var(--color-text-secondary)]">{line}</p>;
}

function WhatWasNotSeen({ found, onShowSettings }: { found: Found; onShowSettings: () => void }) {
  const t = useTranslations('projects.choose');
  const isMac = hostPlatformFrom(navigator.userAgent) === 'macos';
  const ended = found.stage.kind === 'done' ? found.stage.ended : 'whole';
  const lines: ReactNode[] = [
    ended === 'stopped' ? t('partStopped') : null,
    ended === 'too-many' ? t('partMany', { count: found.looked }) : null,
    ended === 'too-slow' ? t('partTooSlow') : null,
    ended !== 'too-slow' && found.slow > 0 ? t('partSlow', { count: found.slow }) : null,
    found.isDeeper ? t('partDeeper') : null,
  ].filter((line) => line !== null);
  return (
    <div className="text-body text-[color:var(--color-text-tertiary)]" data-testid="projects-window-not-seen">
      {found.refused > 0 ? (
        <p>
          {t(isMac ? 'partRefused' : 'partRefusedOther', { count: found.refused })}
          {isMac ? <> <TextPress lead onClick={onShowSettings}>{t('allow')}</TextPress></> : null}
        </p>
      ) : null}
      {lines.map((line, at) => <p key={at}>{line}</p>)}
    </div>
  );
}

function HowItWasSorted({ projects, recent, isRowTicked, onTick }: {
  projects: readonly Project[];
  recent: number;
  isRowTicked: (project: Project) => boolean;
  onTick: (projects: readonly Project[], isOn: boolean) => void;
}) {
  const t = useTranslations('projects.choose');
  const [isOpen, setOpen] = useState(false);
  const id = useId();
  const ticked = projects.filter((project) => project.isTicked).length;
  const worktrees = projects.reduce((sum, project) => sum + project.worktrees, 0);
  const copies = projects.filter((project) => copyOf(project) !== null).length;
  const fetched = projects.filter((project) => project.facts.kind === 'read' && project.facts.worked.kind === 'only-fetched').length;
  const did = [
    ...(recent > 0 && ticked > 0 ? [t('didTick', { count: ticked })] : []),
    ...(worktrees > 0 ? [t('didWorktrees', { count: worktrees })] : []),
    ...(copies > 0 ? [t('didCopies', { count: copies })] : []),
    ...(fetched > 0 ? [t('didFetched', { count: fetched })] : []),
    t('didOutside'),
  ];
  const here = projects.filter((project) => project.isHere);
  const areAll = here.every(isRowTicked);
  return (
    <div>
      <TextPress aria-expanded={isOpen} aria-controls={id} onClick={() => setOpen(!isOpen)}>{t('sorted', { count: did.length })}</TextPress>
      <RowDisclosure open={isOpen} id={id}>
        <ul className="list-disc space-y-1 py-1 pl-5 text-body text-[color:var(--color-text-secondary)]">
          {did.map((line) => <li key={line}>{line}</li>)}
        </ul>
        <TextPress onClick={() => onTick(here, !areAll)}>{t(areAll ? 'tickNone' : 'tickAll')}</TextPress>
      </RowDisclosure>
    </div>
  );
}
