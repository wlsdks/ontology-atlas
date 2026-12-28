import { lazy, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useLocale } from 'use-intl';

import type { AppLocale } from '@/i18n/locales';
import { loadLaterMessages } from '@/i18n/workbench-catalog';
import { COMPUTER_NAMESPACES } from '@/i18n/workbench-namespaces';
import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import type { MonitorSearch } from '@/shared/lib/navigation/screen-searches';
import { useCommittedSearchText } from '@/shared/lib/navigation/use-committed-address';
import { resolveActiveNavDestination } from '@/shared/lib/navigation/nav-destination';
import { useHydrated } from '@/shared/lib/render-timing/use-hydrated';
import { computerPanel, useIsComputerPanelOpen } from '@/shared/lib/work-status/computer-panel';
import { isWorkStatusAvailable } from '@/shared/lib/work-status/tauri-work-status';
import { SilentSuspense } from '@/shared/ui/fallbacks/silent-suspense';
import { StatusBar } from '@/widgets/status-bar';

const pieceIn = (locale: AppLocale) => lazy(async () => {
  const [piece] = await Promise.all([import('./ComputerPanelPiece'), loadLaterMessages(locale, COMPUTER_NAMESPACES)]);
  return piece;
});
const PIECES: Record<AppLocale, ReturnType<typeof pieceIn>> = { en: pieceIn('en'), ko: pieceIn('ko'), ja: pieceIn('ja'), zh: pieceIn('zh') };

/** The bar at the foot of the window on every screen of the app, and the panel of this computer over the screens that do not draw it themselves. */
export function StatusBarSeat({ pathname }: { pathname: string }) {
  const hydrated = useHydrated();
  return hydrated && isWorkStatusAvailable() ? <Seat pathname={pathname} /> : null;
}

function Seat({ pathname }: { pathname: string }) {
  const navigate = useNavigate({ from: '/$locale' });
  const isOnWork = resolveActiveNavDestination(pathname) === 'workStatus';
  const isOnTrees = useCommittedSearchText('view') === 'worktrees' && isOnWork;
  const ComputerPanelApart = PIECES[useLocale() as AppLocale];
  const isOpen = useIsComputerPanelOpen();
  // It reads for as long as it is mounted, so no longer than it is seen.
  const [isDrawn, setIsDrawn] = useState(false);
  if (isOpen && !isOnWork && !isDrawn) setIsDrawn(true);
  if (isOnWork && isDrawn) setIsDrawn(false);
  // A layout effect, so that a screen which opens it on arrival does so afterwards.
  const shownOver = useRef(pathname);
  useLayoutEffect(() => {
    if (shownOver.current !== pathname) computerPanel.close();
    shownOver.current = pathname;
  }, [pathname]);
  return (
    <>
      {isDrawn ? <SilentSuspense><ComputerPanelApart onExited={() => setIsDrawn(false)} /></SilentSuspense> : null}
      <StatusBar
        isComputerOpen={isOpen}
        isOnTrees={isOnTrees}
        onComputer={computerPanel.toggle}
        // The session that is open in Work is open there again after the worktrees.
        onTrees={() => void navigate({ to: '/$locale/work-status/', search: previous => ({ session: isOnWork ? (previous as MonitorSearch).session : undefined, view: isOnTrees ? undefined : 'worktrees' }) })}
        onUsage={() => void navigate(AGENTS_CHAT_ADDRESS)}
      />
    </>
  );
}
