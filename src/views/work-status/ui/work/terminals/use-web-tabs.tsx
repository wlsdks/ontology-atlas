import { useRef, useSyncExternalStore, type RefObject } from 'react';
import { Globe } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { WebTab } from '@/shared/lib/web-tab/web-tabs';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { webTabs } from '../web-desk';
import type { WorkTab } from './WorkTabs';

/** The host an address names, with its port; `null` for none. */
export const hostOf = (address: string): string | null => (URL.canParse(address) ? new URL(address).host : null);

export interface PlaceWebTabs {
  tabs: readonly WebTab[];
  /** Over the terminals of the place; `null` while one of those is shown. */
  shown: WebTab | null;
  nameOf: (tab: WebTab) => string;
  /** For the row of tabs, after the terminals. */
  row: readonly WorkTab[];
  has: (key: string) => boolean;
  show: (key: string | null) => void;
  close: (key: string) => void;
  add: () => void;
  /** Of the shown tab's address. */
  fieldRef: RefObject<HTMLInputElement | null>;
  /** Gives the shown page the typing focus, or its field while there is none. */
  focus: () => void;
}

/** The browser tabs of one place, by `ofTask` or `ofProject` of the desk; `null` has none. */
export function useWebTabs(place: string | null): PlaceWebTabs {
  const t = useTranslations('workStatus.startWork.browser');
  const { tabs, shown } = useSyncExternalStore(webTabs.subscribe, () => webTabs.of(place ?? ''));
  const fieldRef = useRef<HTMLInputElement>(null);
  const nameOf = ({ state }: WebTab) => state?.title || hostOf(state?.address ?? '') || t('name');
  const has = (key: string) => tabs.some(({ id }) => id === key);
  return {
    tabs,
    shown: tabs.find(({ id }) => id === shown) ?? null,
    nameOf,
    row: tabs.map((tab) => ({ key: tab.id, name: nameOf(tab), icon: <Globe size={ICON_SIZE.md} />, testId: 'work-browser-tab', isClosable: true, closes: t('close') })),
    has,
    show: (key) => {
      if (place !== null) webTabs.show(place, key);
    },
    close: (key) => {
      if (place !== null) webTabs.close(place, key);
    },
    add: () => {
      if (place !== null) webTabs.add(place);
    },
    fieldRef,
    focus: () => {
      const front = webTabs.of(place ?? '');
      const tab = front.tabs.find(({ id }) => id === front.shown);
      if (tab && tab.page !== null && !tab.state?.trouble) webTabs.focus(tab.id);
      else fieldRef.current?.focus({ preventScroll: true });
    },
  };
}
