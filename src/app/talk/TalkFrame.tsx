import { useContext, useSyncExternalStore } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import type { AppLocale } from '@/i18n/locales';
import { WidgetErrorFallback } from '@/shared/ui';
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
  const t = useTranslations('topology.widgetError');
  const view = useSyncExternalStore(screens.subscribe, screens.read, nothing);
  const isOnShow = useSyncExternalStore(screens.subscribe, screens.isOnShow, no);
  const isHere = view !== null && view.offer.folder === folder;
  const isOpen = isHere && isOnShow && view.offer.isPanelOpen;
  const { piece: TalkPiece, failure, retry } = useTalkPiece({ hasPlace: isHere, isOpen, locale: useLocale() as AppLocale });
  if (!isHere) return null;
  if (TalkPiece) return <TalkPiece view={view} screens={screens} isOnShow={isOnShow} />;
  if (!failure || !isOpen) return null;
  return (
    <div className="relative w-0 shrink-0">
      <WidgetErrorFallback error={failure} onReset={retry} title={t('panelTitle')} body={t('body')} retryLabel={t('retry')} className="absolute right-2 top-2 w-[320px]" />
    </div>
  );
}
