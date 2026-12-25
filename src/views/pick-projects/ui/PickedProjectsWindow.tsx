import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import { useLocalVault } from '@/entities/vault-session';
import { ProjectsWindow } from '@/features/projects-folder';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { nothingRunning, runningThings, subscribeRunning } from '@/shared/lib/navigation/running-things';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { changeProjects, projectsOpened } from '@/shared/lib/projects-folder/tauri-projects-folder';

/** Asks which projects of a picked folder to open. One chosen from before opens as it was left. */
export function PickedProjectsWindow() {
  const { pickedProjects, dismissPickedProjects, open, openAt } = useLocalVault('pickedProjects');
  const t = useTranslations('projects.choose');
  const failureSentence = useFailureSentence();
  const { chats } = useSyncExternalStore(subscribeRunning, runningThings, nothingRunning);
  /** Kept while the window leaves the screen. */
  const [last, setLast] = useState(pickedProjects);
  if (pickedProjects !== null && pickedProjects !== last) setLast(pickedProjects);
  /** The pick whose projects of before are all gone, so there is something to ask after all. */
  const [askedAnyway, setAskedAnyway] = useState<number | null>(null);

  const openOne = useCallback((path: string, isOfChoice: boolean) => {
    dismissPickedProjects();
    void openAt(path, { isOfChoice });
  }, [dismissPickedProjects, openAt]);

  const standing = useLatestRef(pickedProjects?.pick ?? null);
  const reopening = useRef<number | null>(null);
  useEffect(() => {
    if (pickedProjects === null || !('folder' in pickedProjects) || !pickedProjects.isOpen) return;
    const { pick } = pickedProjects;
    if (reopening.current === pick) return;
    reopening.current = pick;
    void projectsOpened(0).then((reply) => {
      if (reopening.current !== pick) return;
      const first = reply.kind === 'ok' ? reply.value.opened?.projects.find((project) => !project.isGone) : undefined;
      if (first === undefined) setAskedAnyway(pick);
      else openOne(first.path, true);
    });
  }, [pickedProjects, openOne]);

  if (last === null) return null;
  const isQuestion = 'barred' in last || !last.isOpen || askedAnyway === last.pick;
  if (!isQuestion) return null;
  return (
    <ProjectsWindow
      key={last.pick}
      picked={last}
      isOpen={pickedProjects !== null}
      endsChats={chats > 0}
      onOpenAsOne={(path) => openOne(path, false)}
      onOpenChosen={async (paths) => {
        const pressed = await changeProjects({ kind: 'only', paths: [...paths] });
        if (pressed.kind === 'failed') return failureSentence(pressed.failure, t('openFailed')).sentence;
        const became = pressed.kind === 'ok' ? pressed.value[0] : undefined;
        if (became?.kind !== 'done') return became?.kind === 'not-done' ? failureSentence(became.failure, t('openFailed')).sentence : t('openFailed');
        // Closed meanwhile, or another folder was picked: the open one stays.
        if (standing.current !== last.pick) return null;
        // Text nothing else keeps is asked about there, once nothing here can fail any more.
        openOne(paths[0], true);
        return null;
      }}
      onPickAnother={() => void open()}
      onClose={dismissPickedProjects}
    />
  );
}
