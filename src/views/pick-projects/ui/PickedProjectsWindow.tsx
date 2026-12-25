import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import { useLocalVault } from '@/entities/vault-session';
import { projectAround, ProjectsWindow, readOpenChoice, standsIn } from '@/features/projects-folder';
import type { Opened } from '@/shared/contract/projects-folder';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { nothingRunning, runningThings, subscribeRunning } from '@/shared/lib/navigation/running-things';
import { isAllProjectsRoute } from '@/shared/lib/navigation/nav-destination';
import { hasUnsavedText, leaveUnsavedText } from '@/shared/lib/navigation/unsaved-text';
import { changeProjects, smallMapOf } from '@/shared/lib/projects-folder/tauri-projects-folder';
import { useCommittedAddress } from '@/shared/lib/navigation/use-committed-address';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

/** The first that opens without a question about a map it has not. */
async function firstWithMap(paths: readonly string[]): Promise<string | null> {
  for (const path of paths) {
    const reply = await smallMapOf(path);
    if (reply.kind === 'ok' && reply.value.map !== null) return path;
  }
  return null;
}

const standing = (opened: Opened | null) => (opened?.projects ?? []).flatMap(({ path, isGone }) => (isGone ? [] : [path]));

/** Asks which projects of a picked folder to open. One chosen from before opens as it was left. */
export function PickedProjectsWindow() {
  const { pickedProjects, dismissPickedProjects, open, openAt, handle, status } = useLocalVault('pickedProjects', 'handle', 'status');
  const navigate = useNavigate({ from: '/$locale' });
  const t = useTranslations('projects.choose');
  const failureSentence = useFailureSentence();
  const { chats } = useSyncExternalStore(subscribeRunning, runningThings, nothingRunning);
  /** Kept while the window leaves the screen. */
  const [last, setLast] = useState(pickedProjects);
  if (pickedProjects !== null && pickedProjects !== last) setLast(pickedProjects);
  /** The pick whose projects of before are all gone, so there is something to ask after all. */
  const [askedAnyway, setAskedAnyway] = useState<number | null>(null);

  const current = useLatestRef(pickedProjects?.pick ?? null);
  const folderInFront = status === 'loaded' && handle ? getTauriVaultRootPath(handle) ?? null : null;
  const inFront = useLatestRef(folderInFront);
  const { pathname } = useCommittedAddress();
  /** Opens nothing once the pick it was asked for was closed, or another folder was picked: the open one stays. */
  const openAsOne = (pick: number, path: string) => {
    if (current.current !== pick) return;
    dismissPickedProjects();
    if (isAllProjectsRoute(pathname)) void navigate(DESTINATION_ADDRESS.map);
    void openAt(path, { isOfChoice: false });
  };
  /** One opens as today. Several stand side by side, and the folder in front stays where it is one of them. */
  const openChosen = async (pick: number, opened: Opened | null) => {
    const there = standing(opened);
    const isInFront = projectAround(opened, inFront.current) !== null;
    const front = isInFront ? null : there.length > 1 ? await firstWithMap(there) : there[0]!;
    if (current.current !== pick) return;
    dismissPickedProjects();
    if (hasUnsavedText() && !(await leaveUnsavedText())) return;
    if (there.length > 1) void navigate({ to: '/$locale/all-projects/' });
    // The screen of all has nothing to show for one.
    else if (isAllProjectsRoute(pathname)) void navigate(DESTINATION_ADDRESS.map);
    if (front !== null) void openAt(front, { isOfChoice: true });
  };
  const openChosenRef = useLatestRef(openChosen);

  const reopening = useRef<number | null>(null);
  useEffect(() => {
    if (pickedProjects === null || !('folder' in pickedProjects) || !pickedProjects.isOpen) return;
    const { pick } = pickedProjects;
    if (reopening.current === pick) return;
    reopening.current = pick;
    void readOpenChoice().then((opened) => {
      if (standing(opened).length === 0) setAskedAnyway(pick);
      else void openChosenRef.current(pick, opened);
    });
  }, [pickedProjects, openChosenRef]);

  if (last === null) return null;
  const isQuestion = 'barred' in last || !last.isOpen || askedAnyway === last.pick;
  if (!isQuestion) return null;
  return (
    <ProjectsWindow
      key={last.pick}
      picked={last}
      isOpen={pickedProjects !== null}
      endsChats={(paths) => chats > 0 && !paths?.some((path) => folderInFront !== null && standsIn(folderInFront, path))}
      onOpenAsOne={(path) => openAsOne(last.pick, path)}
      onOpenChosen={async (paths) => {
        const pressed = await changeProjects({ kind: 'only', paths: [...paths] });
        if (pressed.kind === 'failed') return failureSentence(pressed.failure, t('openFailed')).sentence;
        const became = pressed.kind === 'ok' ? pressed.value[0] : undefined;
        if (became?.kind !== 'done') return became?.kind === 'not-done' ? failureSentence(became.failure, t('openFailed')).sentence : t('openFailed');
        // One of them may have gone since it was listed; an open folder is not left for a place that is empty.
        const opened = await readOpenChoice();
        if (!standing(opened).some((path) => paths.includes(path))) return t('openFailed');
        // Text nothing else keeps is asked about there, once nothing here can fail any more.
        await openChosen(last.pick, opened);
        return null;
      }}
      onPickAnother={() => open()}
      onClose={dismissPickedProjects}
    />
  );
}
