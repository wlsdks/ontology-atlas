import { useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import { moruShownPreference } from '@/features/moru';
import { moruHere } from '@/shared/lib/agent-chat/moru-here';
import { commandKey } from '@/shared/lib/keyboard/command-key';
import { useTypingShortcuts } from '@/shared/lib/keyboard/use-typing-shortcut';
import { modalStands } from '@/shared/lib/overlays/escape-layers';
import { pageDocks, useAppTalk, type PageDock } from '@/widgets/agent-talk-panel';

import { MoruBesideThePanel } from '../moru/MoruBesideThePanel';
import { useMoruOfPageDock } from '../moru/use-moru-talk';
import { usePanelMove, type MoruInHand, type MovedPanel } from '../moru/use-panel-move';
import { ON_THE_BAR } from './screen-places';
import { useRoomOnTheTitleBar } from './use-room-on-the-page';

const nothing = () => {};

function dockOfThePage(): MovedPanel | null {
  const element = document.querySelector<HTMLElement>('[data-page-dock]');
  return element && { element, width: element.offsetWidth };
}

/** Moru on a page that docks a conversation of its own: the dock folds into him and opens from him. */
export function StandingPageDock({ pathname, folder, dock }: { pathname: string; folder: string; dock: PageDock }) {
  const t = useTranslations('moru');
  const { width } = useAppTalk().runtimes.chatWidth;
  const { isOpen, conversation } = dock;
  const isMoruHere = moruShownPreference.use();
  const moruRef = useRef<MoruInHand | null>(null);
  const told = useSyncExternalStore(pageDocks.subscribe, () => pageDocks.toldBy(conversation), () => undefined);
  const talk = useMoruOfPageDock({ folder, conversation, told: told?.told, isDrawn: isOpen });
  const [panelTop, setPanelTop] = useState(0);
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the page's own layout decides it
    setPanelTop(Math.round(dockOfThePage()?.element.getBoundingClientRect().top ?? 0));
  }, [conversation, isOpen]);
  usePanelMove({ screens: pageDocks, isOnShow: true, isOpen, width, moruRef, onMoves: nothing, panelOf: dockOfThePage });

  const press = useCallback(() => pageDocks.press('flies'), []);
  const host = useMemo(() => ({ foldLabel: `${t('hide')} ${commandKey()}J`, onFold: press }), [press, t]);
  useLayoutEffect(() => (isMoruHere ? pageDocks.standFor(host) : undefined), [host, isMoruHere]);
  useLayoutEffect(() => (isMoruHere ? moruHere.stand() : undefined), [isMoruHere]);

  useTypingShortcuts([{
    combo: { key: 'j', meta: true },
    inFields: true,
    onFire: () => {
      if (!modalStands()) pageDocks.press('turns');
    },
  }]);

  return isMoruHere ? (
    <>
      <RoomAtTheBarsEnd isKept={!isOpen} />
      <MoruBesideThePanel moruRef={moruRef} talk={talk} isPanelOpen={isOpen} corner={ON_THE_BAR} arrival={pathname} panelTop={panelTop} onPress={press} onTakenOff={nothing} onShowConcept={nothing} />
    </>
  ) : null;
}

/** Drawn before him: he looks for the page's controls once they have made room. */
function RoomAtTheBarsEnd({ isKept }: { isKept: boolean }) {
  useRoomOnTheTitleBar(isKept);
  return null;
}
