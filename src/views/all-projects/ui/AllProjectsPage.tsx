import { useNavigate } from '@tanstack/react-router';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { useLocalVault } from '@/entities/vault-session';
import { projectAround, readOpenChoice, useOpenChoice } from '@/features/projects-folder';
import type { OpenProject, Opened } from '@/shared/contract/projects-folder';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { runningThings } from '@/shared/lib/navigation/running-things';
import { lookForChoosing } from '@/shared/lib/projects-folder/tauri-projects-folder';
import { shownName } from '@/shared/lib/projects-folder/shown-name';
import { useVisibleClock } from '@/shared/lib/render-timing/use-visible-clock';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { Button, EmptyState } from '@/shared/ui';
import { PageHeaderBar } from '@/shared/ui/layout/page-header-bar';

import { inOrder, type Doing } from '../model/project-doing';
import { placeMaps } from '../model/place-maps';
import { useDoing } from '../model/use-doing';
import { useSmallMaps } from '../model/use-small-maps';
import { EndsChatQuestion } from './EndsChatQuestion';
import { ProjectCell } from './ProjectCell';

/** How often "2 minutes" becomes "3". */
const AGE_TICK_MS = 30_000;

/** Every open project as its own small map; a press opens it. */
export function AllProjectsPage() {
  const t = useTranslations('projects.all');
  const opened = useOpenChoice();
  const { chooseProjects, open } = useLocalVault();
  const [isKnown, setKnown] = useState(opened !== null);
  useEffect(() => {
    void readOpenChoice().then(() => setKnown(true));
  }, []);

  const choose = async () => {
    if (opened === null) {
      await open();
      return;
    }
    await lookForChoosing();
    chooseProjects(opened.folder);
  };
  const isEmpty = opened === null || opened.projects.length === 0;
  return (
    <div data-testid="all-projects" className="flex h-full min-h-full flex-1 flex-col bg-[color:var(--color-map-ground)]">
      <PageHeaderBar
        frame="page"
        isOverFolders
        title={t('title')}
        actions={isEmpty ? undefined : <Button variant="ghost" size="sm" onClick={() => void choose()} data-testid="all-projects-choose">{t('choose')}</Button>}
      />
      {isEmpty ? (
        isKnown ? (
          <div className="flex flex-1 items-center justify-center p-6">
            <EmptyState
              title={t('emptyTitle')}
              titleAs="h2"
              description={t('emptyBody')}
              tone="solid"
              align="center"
              action={<Button onClick={() => void choose()} data-testid="all-projects-choose">{t('choose')}</Button>}
            />
          </div>
        ) : null
      ) : (
        <OpenProjects opened={opened} />
      )}
    </div>
  );
}

/** The room the maps have, before the first paint and whenever it changes. */
function useRoom() {
  const ref = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const measure = () => setRoom((before) => (before.width === box.clientWidth && before.height === box.clientHeight ? before : { width: box.clientWidth, height: box.clientHeight }));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  return [ref, room] as const;
}

/** What needs the person first; else how many there are. */
function useHeadline(projects: readonly OpenProject[], doing: ReadonlyMap<string, Doing>): string {
  const t = useTranslations('projects.all');
  const waiting = projects.filter(({ path }) => doing.get(path)?.kind === 'waits');
  if (waiting.length === 1) return t('waits', { name: shownName(waiting[0]!.name) });
  return waiting.length > 1 ? t('waitsMany', { count: waiting.length }) : t('count', { count: projects.length });
}

function OpenProjects({ opened }: { opened: Opened }) {
  const t = useTranslations('projects.all');
  const navigate = useNavigate({ from: '/$locale' });
  const { handle, status, openAt } = useLocalVault('handle', 'status');
  const doing = useDoing(opened);
  const projects = useMemo(() => inOrder(opened.projects, doing), [opened, doing]);
  const mapOf = useSmallMaps(projects);
  const nowMs = useVisibleClock(AGE_TICK_MS);
  const headline = useHeadline(projects, doing);
  const [roomRef, room] = useRoom();
  const places = placeMaps(projects.length, room.width, room.height);
  const names = useMemo(() => {
    const count = new Map<string, number>();
    for (const { name } of projects) count.set(name, (count.get(name) ?? 0) + 1);
    return count;
  }, [projects]);

  const inFront = status === 'loaded' && handle ? projectAround(opened, getTauriVaultRootPath(handle) ?? null)?.path : undefined;
  /** The project that was pressed: its map comes once it stands in front, which may take a question first. */
  const [wanted, setWanted] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [asked, setAsked] = useState<OpenProject | null>(null);
  useEffect(() => {
    if (wanted !== null && wanted === inFront) void navigate(DESTINATION_ADDRESS.map);
  }, [wanted, inFront, navigate]);

  const bringToFront = async ({ path }: OpenProject) => {
    setAsked(null);
    setWanted(path);
    if (path === inFront) return;
    setOpening(path);
    const { opened: isOpened } = await openAt(path, { isOfChoice: true });
    if (!isOpened) setOpening(null);
  };
  const press = (project: OpenProject) => {
    if (project.path !== inFront && runningThings().chats > 0) setAsked(project);
    else void bringToFront(project);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="shrink-0 px-6 pb-2 pt-5">
        <h2 data-testid="all-projects-headline" className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{headline}</h2>
        <p className="mt-0.5 text-body leading-body text-[color:var(--color-text-secondary)]">{t('lead')}</p>
      </header>
      <div ref={roomRef} className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <ul className="flex min-h-full flex-wrap content-center justify-center" aria-label={t('title')}>
          {projects.map((project) => (
            <li key={project.path} className="min-w-0" style={{ width: `${100 / places.columns}%` }}>
              <ProjectCell
                project={project}
                doing={doing.get(project.path)}
                map={mapOf(project.path)}
                places={places}
                isNamedTwice={(names.get(project.name) ?? 0) > 1}
                nowMs={nowMs}
                isOpening={opening === project.path}
                onOpen={() => press(project)}
              />
            </li>
          ))}
        </ul>
      </div>
      <EndsChatQuestion name={asked ? shownName(asked.name) : null} onStay={() => setAsked(null)} onOpen={() => asked && void bringToFront(asked)} />
    </div>
  );
}
