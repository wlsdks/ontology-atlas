import { useContext, useEffect, useSyncExternalStore } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import type { AppLocale } from '@/i18n/locales';
import { WidgetErrorFallback } from '@/shared/ui';
import { ErrorBoundary } from '@/shared/ui/fallbacks/error-boundary';
import { TalkContext, type AppTalk } from '@/widgets/acp-chat-panel';

import { useTalkPiece } from './talk-piece';

const nothing = () => null;
const no = () => false;

/** The talk beside the pane, outside the screen in it. A screen of a folder that is gone leaves nothing. */
export function TalkFrame() {
  const talk = useContext(TalkContext);
  return talk ? <OfferedTalk {...talk} /> : null;
}

function OfferedTalk({ folder, screens }: AppTalk) {
  const view = useSyncExternalStore(screens.subscribe, screens.read, nothing);
  const isOnShow = useSyncExternalStore(screens.subscribe, screens.isOnShow, no);
  const isHere = view !== null && view.offer.folder === folder;
  const isOpen = isHere && isOnShow && view.offer.isPanelOpen;
  const { piece: TalkPiece, failure, retry } = useTalkPiece({ hasPlace: isHere && isOnShow, isOpen, locale: useLocale() as AppLocale });
  useEffect(() => {
    if (TalkPiece) screens.pieceCame();
  }, [TalkPiece, screens]);
  if (!isHere) return null;
  if (TalkPiece) {
    return (
      // Beside every screen, so a fault in its drawing would take the whole app with it.
      <ErrorBoundary fallback={({ error, reset }) => (isOnShow ? <TalkNotDrawn error={error} onRetry={reset} /> : null)}>
        <TalkPiece view={view} screens={screens} isOnShow={isOnShow} />
      </ErrorBoundary>
    );
  }
  return failure && isOpen ? <TalkNotDrawn error={failure} onRetry={retry} /> : null;
}

function TalkNotDrawn({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const t = useTranslations('topology.widgetError');
  return (
    <div className="relative w-0 shrink-0">
      <WidgetErrorFallback error={error} onReset={onRetry} title={t('panelTitle')} body={t('body')} retryLabel={t('retry')} className="absolute right-2 top-2 w-[320px]" />
    </div>
  );
}
