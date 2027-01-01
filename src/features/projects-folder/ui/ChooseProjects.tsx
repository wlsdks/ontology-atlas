import { useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import type { Found, Project } from '@/shared/contract/projects-folder';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { scrollEdgeMask, useScrollEdges } from '@/shared/lib/overlays/use-scroll-edges';
import { shownPath } from '@/shared/lib/projects-folder/shown-name';
import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';
import { Button } from '@/shared/ui/controls/button';
import { RowDisclosure } from '@/shared/ui/controls/row-disclosure';
import { TextPress } from '@/shared/ui/controls/text-press';
import { Input } from '@/shared/ui/fields/input';

import { arrange, copyOf } from '../model/arrange';
import { isTicked, type Ticks } from '../model/ticks';
import { useIsStill } from '../model/use-is-still';
import { ProjectsList } from './ProjectsList';
import { useFocusOnMount } from './use-focus-on-mount';
import { WhatWasNotSeen } from './WhatWasNotSeen';

/** From this many rows on, a name is found faster by typing it. */
const FIND_FROM = 12;
/** A look that has found nothing more for this long waits for the disk, and the head says so. */
export const STILL_MS = 1500;

export interface ChooseProjectsProps {
  folder: string;
  found: Found;
  isOver: boolean;
  /** The look ticked the projects that are open, not those worked on lately. */
  isAnew: boolean;
  ticks: Ticks;
  onTick: (projects: readonly Project[], isOn: boolean) => void;
  endsChats: (paths: readonly string[]) => boolean;
  failure: string | null;
  onOpen: (paths: readonly string[]) => Promise<void>;
  onAdd: () => void;
  onStop: () => void;
  onShowSettings: () => void;
  onPickAnother: () => void;
}

/** The list between a head and a row of buttons that stay where they are. */
export function ChooseProjects({ folder, found, isOver, isAnew, ticks, onTick, endsChats, failure, onOpen, onAdd, onStop, onShowSettings, onPickAnother }: ChooseProjectsProps) {
  const t = useTranslations('projects.choose');
  const locale = useLocale();
  const [now] = useState(() => new Date());
  const [query, setQuery] = useState('');
  const [isOpening, setOpening] = useState(false);
  /** The person touched the list while it was read, or their pointer is over it, so its order stays (`arrange`). */
  const [isTouched, setTouched] = useState(false);
  const [isUnderPointer, setUnderPointer] = useState(false);
  const touch = isOver ? undefined : () => setTouched(true);
  /** From the start where more is still found: a field that came later would push the rows down. */
  const [hasFind] = useState(!isOver);
  const findRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(listRef);
  useFocusOnMount(rootRef);

  const { projects } = found;
  const arranged = useMemo(() => arrange(found, now.getTime(), isTouched || isUnderPointer, locale), [found, now, isTouched, isUnderPointer, locale]);
  const places = useMemo(() => new Map(projects.map(({ path, above, name }) => [path, above === '' ? name : `${above}/${name}`])), [projects]);
  const isFinding = query.trim() !== '';
  const isRowTicked = (project: Project) => isTicked(ticks, project);
  const chosen = projects.filter(isRowTicked);
  const ends = chosen.length > 0 && endsChats(chosen.map(({ path }) => path));

  const open = async (paths: readonly string[]) => {
    if (isOpening || paths.length === 0) return;
    setOpening(true);
    await onOpen(paths);
    setOpening(false);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (isImeComposing(event) || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement;
    const isTick = target.matches('[data-project-tick]');
    if (event.key === '/' && target !== findRef.current && findRef.current) {
      event.preventDefault();
      findRef.current.focus();
    } else if (event.key === 'Enter' && (isTick || target === findRef.current || target === event.currentTarget)) {
      event.preventDefault();
      // What stands ticked may be out of sight then: only the button, which counts it, opens it.
      if (!isFinding) void open(chosen.map(({ path }) => path));
      else if (target === findRef.current) event.currentTarget.querySelector<HTMLElement>('[data-project-tick]:enabled')?.focus();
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
    <div ref={rootRef} tabIndex={-1} className="flex min-h-0 flex-1 flex-col focus:outline-none" onKeyDown={onKeyDown}>
      <div className="px-6 pb-3 pt-5">
        <h2 id="projects-window-title" title={displayFolderPath(folder)} className="break-keep pr-9 text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">
          {t(isOver ? 'title' : 'soFar', { count: projects.length, folder: shownPath(displayFolderPath(folder)) })}
        </h2>
        <Lead found={found} isOver={isOver} isAnew={isAnew} isTickedByLook={ticks.bySight === null} onStop={onStop} />
        {hasFind || projects.length >= FIND_FROM ? (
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
      <div
        ref={listRef}
        className="atlas-scroll-quiet min-h-0 flex-1 overflow-y-auto px-6 pb-3"
        // Taller than the space between two rows, so the last one shown is seen to go on.
        style={scrollEdgeMask(edges, '3rem')}
        data-testid="projects-window-list"
        onPointerDown={touch}
        onFocus={touch}
        // A list that grows under a pointer at rest reports it too; only a hand that moves counts.
        onPointerMove={isOver || isUnderPointer ? undefined : (event: PointerEvent) => setUnderPointer(event.movementX !== 0 || event.movementY !== 0)}
        onPointerLeave={() => setUnderPointer(false)}
      >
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
            onTick,
            onOnly: ({ path }) => void open([path]),
            placeAt: (path) => places.get(path) ?? '',
            isLooking: !isOver,
            now,
          }}
        />
        {isOver ? <WhatWasNotSeen found={found} onShowSettings={onShowSettings} /> : null}
        {arranged.kind === 'sorted' && !isFinding ? (
          <HowItWasSorted projects={projects} isAnew={isAnew} isTickedByLook={ticks.bySight === null && arranged.recent.length > 0} isRowTicked={isRowTicked} onTick={onTick} />
        ) : null}
        <p className="mt-3 break-keep text-label text-[color:var(--color-text-tertiary)]">{t('untouched')}</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-[color:var(--color-divider)] px-6 py-4">
        {failure !== null || ends ? (
          <div className="flex-[1_0_100%] break-keep text-body">
            {failure !== null ? <p role="alert" className="text-[color:var(--color-danger-text)]">{failure}</p> : null}
            {ends ? <p data-testid="projects-window-ends-chats" className="text-[color:var(--color-text-secondary)]">{t('endsChats')}</p> : null}
          </div>
        ) : null}
        <TextPress onClick={onAdd}>{t('addByHand')}</TextPress>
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

/** One line under the head: what stands ticked, or how far the look has come and a press that ends it. */
function Lead({ found, isOver, isAnew, isTickedByLook, onStop }: { found: Found; isOver: boolean; isAnew: boolean; isTickedByLook: boolean; onStop: () => void }) {
  const t = useTranslations('projects.choose');
  const isStill = useIsStill(found, STILL_MS);
  const ticked = isTickedByLook ? found.projects.filter((project) => project.isTicked && project.isHere).length : 0;
  const read = found.projects.filter((project) => project.facts.kind === 'read').length;
  const isCounting = !isOver && !isStill;
  const line = isOver ? (ticked === 0 ? t('leadNone') : isAnew ? t('leadOpen', { count: ticked }) : t('lead', { recent: ticked }))
    : isStill ? t('leadSlow')
    : found.stage.kind === 'names' ? t('leadNames', { count: found.looked })
    : t('leadFacts', { count: found.projects.length, read });
  return (
    <div className="mt-1 flex items-baseline justify-between gap-x-4 text-body text-[color:var(--color-text-secondary)]">
      {/* A count that runs is not read out. */}
      <p role={isCounting ? undefined : 'status'} className="min-w-0 break-keep tabular-nums">{line}</p>
      {isOver ? null : <TextPress lead onClick={onStop}>{t('stopHere')}</TextPress>}
    </div>
  );
}

function HowItWasSorted({ projects, isAnew, isTickedByLook, isRowTicked, onTick }: {
  projects: readonly Project[];
  isAnew: boolean;
  isTickedByLook: boolean;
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
    ...(!isAnew && isTickedByLook && ticked > 0 ? [t('didTick', { count: ticked })] : []),
    ...(worktrees > 0 ? [t('didWorktrees', { count: worktrees })] : []),
    ...(!isAnew && copies > 0 ? [t('didCopies', { count: copies })] : []),
    ...(fetched > 0 ? [t('didFetched', { count: fetched })] : []),
    t('didOutside'),
  ];
  const here = projects.filter((project) => project.isHere);
  const areAll = here.every(isRowTicked);
  return (
    <div className="mt-3">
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
