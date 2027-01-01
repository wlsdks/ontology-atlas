import { useNavigate } from '@tanstack/react-router';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { useLocalVault } from '@/entities/vault-session';
import { lookAgainAround, namesApart, projectAround, readOpenChoice, useFollowPlaces, useOpenChoice } from '@/features/projects-folder';
import type { OpenProject, Opened } from '@/shared/contract/projects-folder';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { chatWaits } from '@/shared/lib/agent-chat/chat-waits';
import { cn } from '@/shared/lib/cn';
import { runningThings } from '@/shared/lib/navigation/running-things';
import { lookForChoosing } from '@/shared/lib/projects-folder/tauri-projects-folder';
import { shownName } from '@/shared/lib/projects-folder/shown-name';
import { useVisibleClock } from '@/shared/lib/render-timing/use-visible-clock';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { Button, EmptyState } from '@/shared/ui';
import { TextPress } from '@/shared/ui/controls/text-press';
import { PAGE_HEADER_FRAMES, PageHeaderBar } from '@/shared/ui/layout/page-header-bar';

import type { Doing } from '../model/project-doing';
import { placeMaps } from '../model/place-maps';
import { useProjectNews } from '../model/use-project-news';
import { useDoing } from '../model/use-doing';
import { useSmallMaps } from '../model/use-small-maps';
import { useSteadyOrder } from '../model/use-steady-order';
import { EndsChatQuestion } from './EndsChatQuestion';
import { NewsLine } from './NewsLine';
import { ProjectCell } from './ProjectCell';

/** How often "2 minutes" becomes "3". */
const AGE_TICK_MS = 30_000;

/** Every open project as its own small map; a press opens it. */
export function AllProjectsPage() {
  const t = useTranslations('projects.all');
  const opened = useOpenChoice();
  const { chooseProjects, open } = useLocalVault();
  const [isKnown, setKnown] = useState(opened !== null);
  useFollowPlaces();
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

/** What needs the person first, as the way to it; else who works, or how many there are. */
function Headline({ projects, doing, names, onShow }: { projects: readonly OpenProject[]; doing: ReadonlyMap<string, Doing>; names: ReadonlyMap<string, string>; onShow: (path: string) => void }) {
  const t = useTranslations('projects.all');
  const those = (kind: Doing['kind']) => projects.filter(({ path }) => doing.get(path)?.kind === kind);
  const [waiting, working] = [those('waits'), those('works')];
  const nameOf = ({ path }: OpenProject) => names.get(path) ?? '';
  if (waiting.length === 0) return <>{working.length === 1 ? t('worksIn', { name: nameOf(working[0]!) }) : t('count', { count: projects.length })}</>;
  return (
    <TextPress onClick={() => onShow(waiting[0]!.path)} className="text-title font-[var(--font-weight-strong)]" data-testid="all-projects-show-waiting">
      {waiting.length === 1 ? t('waits', { name: nameOf(waiting[0]!) }) : t('waitsMany', { count: waiting.length })}
    </TextPress>
  );
}

function OpenProjects({ opened }: { opened: Opened }) {
  const t = useTranslations('projects.all');
  const navigate = useNavigate({ from: '/$locale' });
  const { handle, status, openAt } = useLocalVault('handle', 'status');
  const doing = useDoing(opened);
  const projects = useSteadyOrder(opened.projects, doing);
  const mapOf = useSmallMaps(projects);
  const news = useProjectNews(opened);
  const nowMs = useVisibleClock(AGE_TICK_MS);
  const [roomRef, room] = useRoom();
  const places = placeMaps(projects.length, room.width, room.height);
  const names = useMemo(() => namesApart(opened.projects), [opened]);

  const root = status === 'loaded' && handle ? getTauriVaultRootPath(handle) ?? null : null;
  const inFront = projectAround(opened, root)?.path;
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
    const { opened: isOpened, refusal } = await openAt(path, { isOfChoice: true });
    if (isOpened) return;
    if (refusal === 'path-missing') {
      setWanted(null);
      await lookAgainAround(path);
    }
    setOpening((now) => (now === path ? null : now));
  };
  const press = (project: OpenProject) => {
    if (project.path !== inFront && runningThings().chats > 0) setAsked(project);
    else void bringToFront(project);
  };
  const show = (path: string) => {
    const cell = [...(roomRef.current?.querySelectorAll<HTMLElement>('[data-path]') ?? [])].find((one) => one.dataset.path === path);
    cell?.focus({ focusVisible: true } as FocusOptions);
  };
  const waits = [...doing.values()].some(({ kind }) => kind === 'waits');
  const ending = asked && {
    opens: names.get(asked.path) ?? '',
    endsIn: (inFront === undefined ? undefined : names.get(inFront)) ?? shownName(root?.split(/[/\\]/).at(-1) ?? ''),
    waits: [...chatWaits.read().values()].some(({ folderRoot }) => folderRoot === root),
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className={cn('shrink-0 pb-2 pt-5', PAGE_HEADER_FRAMES.panes)}>
        <h2 data-testid="all-projects-headline" className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          <Headline projects={projects} doing={doing} names={names} onShow={show} />
        </h2>
        {/* Its room stays, so no map moves when the headline has more to say. */}
        <p className={cn('mt-0.5 text-body leading-body text-[color:var(--color-text-secondary)]', waits && 'invisible')}>{t('lead')}</p>
        <NewsLine news={news} />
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
                apart={names.get(project.path) ?? ''}
                nowMs={nowMs}
                isOpening={opening === project.path}
                onOpen={() => press(project)}
              />
            </li>
          ))}
        </ul>
      </div>
      <EndsChatQuestion ending={ending} onStay={() => setAsked(null)} onOpen={() => asked && void bringToFront(asked)} />
    </div>
  );
}
