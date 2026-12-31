import { useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { useLocale } from 'use-intl';

import type { AppLocale } from '@/i18n/locales';
import { useMapNavigationPending } from '@/shared/lib/navigation/map-navigation-pending';
import { ErrorBoundary } from '@/shared/ui/fallbacks/error-boundary';
import { TalkContext, type AppTalk } from '@/widgets/agent-talk-panel';

import { useTalkPiece } from './talk-piece';
import { TalkNotDrawn } from './TalkNotDrawn';

const nothing = () => null;
const no = () => false;

/** The talk beside the pane, outside the screen in it. A screen of a folder that is gone leaves nothing. */
export function TalkFrame() {
  const talk = useContext(TalkContext);
  return talk ? <OfferedTalk {...talk} /> : null;
}

function OfferedTalk({ folder, screens }: AppTalk) {
  const view = useSyncExternalStore(screens.subscribe, screens.read, nothing);
  const isOffered = useSyncExternalStore(screens.subscribe, screens.isOnShow, no);
  const isHeld = useIsHeldForTheMap(isOffered);
  const isOnShow = isOffered || isHeld;
  const isHere = view !== null && view.offer.folder === folder;
  const isOpen = isHere && isOnShow && view.offer.isPanelOpen;
  const { piece, failure, retry } = useTalkPiece({ hasPlace: isHere && isOnShow, isOpen, locale: useLocale() as AppLocale });
  useEffect(() => {
    if (piece) screens.pieceCame();
  }, [piece, screens]);
  if (!isHere) return null;
  if (piece) {
    return (
      // Beside every screen, so a fault in its drawing would take the whole app with it.
      <ErrorBoundary fallback={({ error, reset }) => (isOnShow ? <TalkNotDrawn error={error} onRetry={reset} /> : null)}>
        <piece.TalkPiece view={view} screens={screens} isOnShow={isOnShow} />
      </ErrorBoundary>
    );
  }
  return failure && isOpen ? <TalkNotDrawn error={failure} onRetry={retry} /> : null;
}

/** Whether the talk that stood beside the last screen still does: the map offers it a place only once its own code is here. */
function useIsHeldForTheMap(isOffered: boolean): boolean {
  const press = useMapNavigationPending()?.id ?? null;
  const [seen, setSeen] = useState({ press, stoodThen: isOffered });
  if (seen.press !== press) setSeen({ press, stoodThen: isOffered });
  return press !== null && seen.press === press && seen.stoodThen;
}
