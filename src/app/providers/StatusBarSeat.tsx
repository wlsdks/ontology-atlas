import { lazy, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useLocale } from 'use-intl';

import type { AppLocale } from '@/i18n/locales';
import { loadLaterMessages } from '@/i18n/workbench-catalog';
import { COMPUTER_NAMESPACES } from '@/i18n/workbench-namespaces';
import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import { hostPlatformFrom } from '@/shared/lib/desktop-shell/host-platform';
import type { MonitorSearch } from '@/shared/lib/navigation/screen-searches';
import { dropRouteCrossfade } from '@/shared/lib/navigation/route-crossfade';
import { useCommittedSearchText } from '@/shared/lib/navigation/use-committed-address';
import { resolveActiveNavDestination } from '@/shared/lib/navigation/nav-destination';
import { autoClearOffer } from '@/shared/lib/preferences/auto-clear-offer-preference';
import { useHydrated } from '@/shared/lib/render-timing/use-hydrated';
import { pollAgain } from '@/shared/lib/scheduling/delays';
import { computerPanel, usagePanel, useIsComputerPanelOpen } from '@/shared/lib/work-status/bar-panels';
import { isWorkStatusAvailable } from '@/shared/lib/work-status/tauri-work-status';
import { SilentSuspense } from '@/shared/ui/fallbacks/silent-suspense';
import { StatusBar } from '@/widgets/status-bar';

const pieceIn = async (locale: AppLocale) => {
  const [piece] = await Promise.all([import('./ComputerPanelPiece'), loadLaterMessages(locale, COMPUTER_NAMESPACES)]);
  return piece;
};
const panelIn = (locale: AppLocale) => lazy(() => pieceIn(locale));
const PANELS: Record<AppLocale, ReturnType<typeof panelIn>> = { en: panelIn('en'), ko: panelIn('ko'), ja: panelIn('ja'), zh: panelIn('zh') };
const offerIn = (locale: AppLocale) => lazy(async () => ({ default: (await pieceIn(locale)).AutoClearOffer }));
const OFFERS: Record<AppLocale, ReturnType<typeof offerIn>> = { en: offerIn('en'), ko: offerIn('ko'), ja: offerIn('ja'), zh: offerIn('zh') };

/** Every build is read then, so not while the app opens. */
const OFFERS_AFTER_MS = 3 * 60_000;

/** Atlas clears build cache on a Mac alone. */
function useOffersAutoClear(): boolean {
  const [isTime, setIsTime] = useState(false);
  const mayOffer = autoClearOffer.use() && hostPlatformFrom(navigator.userAgent) === 'macos';
  useEffect(() => (mayOffer ? pollAgain(() => setIsTime(true), OFFERS_AFTER_MS) : undefined), [mayOffer]);
  return mayOffer && isTime;
}

/** The bar at the foot of the window on every screen of the app, and the panel of this computer over the screens that do not draw it themselves. */
export function StatusBarSeat({ pathname }: { pathname: string }) {
  const hydrated = useHydrated();
  return hydrated && isWorkStatusAvailable() ? <Seat pathname={pathname} /> : null;
}

function Seat({ pathname }: { pathname: string }) {
  const navigate = useNavigate({ from: '/$locale' });
  const isOnWork = resolveActiveNavDestination(pathname) === 'workStatus';
  // Its page says all of it, so no panel stands over it: what would open one shows the first view.
  const isOnComputer = resolveActiveNavDestination(pathname) === 'thisComputer';
  const isOnTrees = useCommittedSearchText('view') === 'worktrees' && isOnWork;
  const locale = useLocale() as AppLocale;
  const ComputerPanelApart = PANELS[locale];
  const AutoClearOffer = OFFERS[locale];
  const isOpen = useIsComputerPanelOpen();
  const offersAutoClear = useOffersAutoClear();
  // It reads for as long as it is mounted, so no longer than it is seen.
  const [isDrawn, setIsDrawn] = useState(false);
  if (isOpen && !isOnWork && !isOnComputer && !isDrawn) setIsDrawn(true);
  if (isOnWork && isDrawn) setIsDrawn(false);
  // A menu press waits for the pane to fade out: one still waiting would open its screen over this later press.
  const leaveFor: typeof navigate = (address) => {
    dropRouteCrossfade();
    return navigate(address);
  };
  // A layout effect, so that a screen which opens it on arrival does so afterwards.
  const shownOver = useRef(pathname);
  useLayoutEffect(() => {
    if (shownOver.current !== pathname) {
      computerPanel.close();
      usagePanel.close();
    }
    shownOver.current = pathname;
  }, [pathname]);
  useEffect(() => {
    if (!isOnComputer || !isOpen) return;
    computerPanel.close();
    void navigate({ to: '/$locale/this-computer/', search: { view: 'overview' } });
  }, [isOnComputer, isOpen, navigate]);
  return (
    <>
      {isDrawn ? <SilentSuspense><ComputerPanelApart onExited={() => setIsDrawn(false)} /></SilentSuspense> : null}
      {offersAutoClear ? <SilentSuspense><AutoClearOffer /></SilentSuspense> : null}
      <StatusBar
        isComputerOpen={isOpen}
        isOnComputer={isOnComputer}
        isOnTrees={isOnTrees}
        onComputer={computerPanel.toggle}
        // The session that is open in Work is open there again after the worktrees.
        onTrees={() => void leaveFor({ to: '/$locale/work-status/', search: previous => ({ session: isOnWork ? (previous as MonitorSearch).session : undefined, view: isOnTrees ? undefined : 'worktrees' }) })}
        onManageAccounts={() => void leaveFor(AGENTS_CHAT_ADDRESS)}
      />
    </>
  );
}
