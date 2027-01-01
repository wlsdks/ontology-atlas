import { useLocation, useNavigate, useRouter } from '@tanstack/react-router';
import { lazy, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react';

import { useLocalVault } from '@/entities/vault-session';
import { standsIn } from '@/features/projects-folder';
import { chatWaits } from '@/shared/lib/agent-chat/chat-waits';
import { requestSurfacesClose } from '@/shared/lib/keyboard/surface-requests';
import { cancelMapNavigation } from '@/shared/lib/navigation/map-navigation-pending';
import { stripLocalePrefix } from '@/shared/lib/navigation/nav-destination';
import { runningThings } from '@/shared/lib/navigation/running-things';
import { arrivingSession, pressedSession, type PressedSession } from '@/shared/lib/navigation/session-arrival';
import { hasUnsavedText, leaveUnsavedText, moveDropsUnsavedText } from '@/shared/lib/navigation/unsaved-text';
import { readPickedFolder } from '@/shared/lib/open-vault/tauri-open-vault-tree-facts';
import { shownName } from '@/shared/lib/projects-folder/shown-name';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { SilentSuspense } from '@/shared/ui/fallbacks/silent-suspense';

const EndsChatQuestion = lazy(() => import('@/views/all-projects').then((module) => ({ default: module.EndsChatQuestion })));

const WORK = '/work-status/';

/** Whether what is open is of the session's project, by the innermost chosen folder it stands in. */
function isOfProject(root: string, { folders, others }: PressedSession): boolean {
  const innermost = (chosen: readonly string[]) => Math.max(0, ...chosen.filter((folder) => standsIn(root, folder)).map(({ length }) => length));
  return innermost(folders) > innermost(others);
}

const isPressed = (session: PressedSession) => pressedSession.read() === session;

/** Whether the window opens the folder without a question: it cannot read one chosen for its code alone, and asks about a map it finds under another name. */
async function opensInWindow(folder: string): Promise<boolean> {
  // eslint-disable-next-line no-restricted-syntax -- a folder that cannot be read is not opened; Work says of its repository why
  const picked = await readPickedFolder(folder).catch(() => null);
  return picked !== null && !(picked.isCode && picked.map === null && picked.mapElsewhere !== null);
}

/**
 * Brings the person to a session pressed in the menu bar: its project opens first where another one is
 * open, then Work, which selects it (`use-arriving-session.ts`). A project the window cannot open leaves
 * the open one where it is. Work reads the session's own repository, whatever code the open map is connected to. Until every question is answered nothing changes.
 */
export function PressedSessionArrival() {
  const { handle, status, restoreAttempted, openAt } = useLocalVault('handle', 'status', 'restoreAttempted');
  const navigate = useNavigate({ from: '/$locale' });
  const router = useRouter();
  const pressed = useSyncExternalStore(pressedSession.subscribe, pressedSession.read, pressedSession.read);
  const [asked, setAsked] = useState<{ session: PressedSession; isOpen: boolean } | null>(null);
  const root = (status === 'loaded' || status === 'loading') && handle ? getTauriVaultRootPath(handle) ?? null : null;

  const letGo = (session: PressedSession) => {
    if (isPressed(session)) pressedSession.write(null);
  };
  const goToWork = async (session: PressedSession, isOfOpenFolder: boolean) => {
    const { pathname, search } = router.latestLocation;
    const isOnWork = stripLocalePrefix(pathname) === WORK;
    if (moveDropsUnsavedText({ pathname, search }, { pathname: isOnWork ? pathname : WORK, search: {} }) && !(await leaveUnsavedText())) return letGo(session);
    if (!isPressed(session)) return;
    cancelMapNavigation();
    if (!hasUnsavedText()) requestSurfacesClose();
    await navigate({ to: '/$locale/work-status/', search: {}, replace: isOnWork });
    // Only now, or the move would take away the session Work has selected.
    if (isPressed(session)) arrivingSession.write({ ...session, isOfOpenFolder });
    letGo(session);
  };
  const openProject = async (session: PressedSession) => {
    const { opened } = await openAt(session.folders[0], { isOfChoice: true });
    if (opened && isPressed(session)) await goToWork(session, true);
    else letGo(session);
  };
  const bring = useEffectEvent(async (session: PressedSession) => {
    if (root !== null && isOfProject(root, session)) return goToWork(session, true);
    const opens = await opensInWindow(session.folders[0]);
    if (!isPressed(session)) return;
    if (!opens) return goToWork(session, false);
    if (root !== null && runningThings().chats > 0) setAsked({ session, isOpen: true });
    else await openProject(session);
  });

  const begun = useRef<PressedSession | null>(null);
  useEffect(() => {
    // Until the folder of the last run is back, it is not known which one is open.
    if (pressed === null || !restoreAttempted || begun.current === pressed) return;
    begun.current = pressed;
    void bring(pressed);
  }, [pressed, restoreAttempted]);

  const isOnWork = useLocation({ select: ({ pathname }) => stripLocalePrefix(pathname) === WORK });
  useEffect(() => {
    if (!isOnWork) return undefined;
    // One its lists have not named by then is not selected at a later visit.
    return () => arrivingSession.write(null);
  }, [isOnWork]);

  if (asked === null) return null;
  const { session, isOpen } = asked;
  return (
    <SilentSuspense>
      <EndsChatQuestion
        ending={isOpen && session === pressed ? {
          opens: shownName(session.folders[0].split(/[/\\]/).at(-1) ?? ''),
          endsIn: shownName(handle?.name ?? ''),
          waits: [...chatWaits.read().values()].some(({ folderRoot }) => folderRoot === root),
        } : null}
        onStay={() => letGo(session)}
        onOpen={() => {
          setAsked({ session, isOpen: false });
          void openProject(session);
        }}
      />
    </SilentSuspense>
  );
}
