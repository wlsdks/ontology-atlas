import type { PageState } from '@/shared/contract/web-pages';
import type { PagePlace, PageStep } from '@/shared/contract/web-tab';

import type { NotOpened, WebTabLink } from './web-tab-link';

export interface WebTab {
  id: string;
  /** Of the page in it; `null` while it still asks for an address. */
  page: number | null;
  state: PageState | null;
  isOpening: boolean;
  /** The address the person sent its page to last, until the page is there, they stop it, or nothing loads. */
  asked: string | null;
  /** Why what was typed last did not open. */
  refused: NotOpened | null;
  /** The person's own browser took what was typed last. */
  wentOutside: boolean;
}

export interface TabsOfPlace {
  tabs: readonly WebTab[];
  /** Over the terminals of the place; `null` while one of those is shown. */
  shown: string | null;
}

export interface WebTabs {
  subscribe(listener: () => void): () => void;
  of(place: string): TabsOfPlace;
  /** Every place that has one. */
  places(): readonly string[];
  /** A new tab, in front. */
  add(place: string): void;
  show(place: string, id: string | null): void;
  /** Ends its page. The tab beside it comes forward, else what stands under the tabs. */
  close(place: string, id: string): void;
  closeAll(place: string): void;
  /** Whether it opened: a new page for a tab without one, else the tab's page goes there. */
  go(id: string, address: string, at: PagePlace): Promise<boolean>;
  step(id: string, step: PageStep): void;
  /** What was asked for did not come, and nothing loads any more. */
  nothingCame(id: string): void;
  /** Gives its page the typing focus while the tab is the one shown. */
  focus(id: string): void;
}

const NONE: TabsOfPlace = { tabs: [], shown: null };
const EMPTY = { page: null, state: null, isOpening: false, asked: null, refused: null, wentOutside: false } as const;

/** The browser tabs of this page of Atlas, each in a place: a task, or a project's own folder. Leaving Work and coming back finds them as they were. */
export function createWebTabs(link: WebTabLink): WebTabs {
  const places = new Map<string, TabsOfPlace>();
  const listeners = new Set<() => void>();
  let last = 0;
  /** `null` until the first page is asked for: a person who opens none has nothing listened for. */
  let said: ReadonlyMap<number, PageState> | null = null;

  const of = (place: string) => places.get(place) ?? NONE;
  const set = (place: string, next: TabsOfPlace) => {
    if (next.tabs.length === 0) places.delete(place);
    else places.set(place, next);
    for (const listener of listeners) listener();
  };
  const placeOf = (id: string) => [...places].find(([, { tabs }]) => tabs.some((tab) => tab.id === id))?.[0];
  const tabOf = (id: string) => [...places.values()].flatMap(({ tabs }) => tabs).find((tab) => tab.id === id);
  const change = (id: string, to: Partial<WebTab>) => {
    const place = placeOf(id);
    if (place === undefined) return;
    const { tabs, shown } = of(place);
    set(place, { tabs: tabs.map((tab) => (tab.id === id ? { ...tab, ...to } : tab)), shown });
  };

  const listens = () => {
    if (said) return;
    said = new Map();
    link.listen((pages) => {
      said = pages;
      for (const { tabs } of [...places.values()]) {
        for (const { id, page, state } of tabs) {
          const now = page === null ? undefined : pages.get(page);
          if (now && now !== state) change(id, { state: now, ...(now.address !== state?.address && { asked: null }) });
        }
      }
    });
  };

  const opens = async (id: string, address: string, at: PagePlace) => {
    listens();
    const opened = await link.open(address, at);
    if (tabOf(id) === undefined) {
      if (typeof opened === 'number') link.close(opened);
      return false;
    }
    if (typeof opened === 'number') change(id, { page: opened, isOpening: false, state: said?.get(opened) ?? null });
    else change(id, { isOpening: false, wentOutside: opened === null, refused: opened });
    return typeof opened === 'number';
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    of,
    places: () => [...places.keys()],
    add(place) {
      const id = `web-${(last += 1)}`;
      set(place, { tabs: [...of(place).tabs, { id, ...EMPTY }], shown: id });
    },
    show(place, id) {
      const now = of(place);
      if (now.shown !== id && (id === null || now.tabs.some((tab) => tab.id === id))) set(place, { ...now, shown: id });
    },
    close(place, id) {
      const { tabs, shown } = of(place);
      const at = tabs.findIndex((tab) => tab.id === id);
      if (at === -1) return;
      const { page } = tabs[at]!;
      const left = tabs.toSpliced(at, 1);
      set(place, { tabs: left, shown: shown === id ? ((left[at] ?? left.at(-1))?.id ?? null) : shown });
      if (page !== null) link.close(page);
    },
    closeAll(place) {
      const { tabs } = of(place);
      if (tabs.length === 0) return;
      set(place, NONE);
      for (const { page } of tabs) if (page !== null) link.close(page);
    },
    async go(id, address, at) {
      const tab = tabOf(id);
      if (!tab || tab.isOpening) return false;
      if (tab.page === null) {
        change(id, { isOpening: true, refused: null, wentOutside: false });
        return opens(id, address, at);
      }
      change(id, { asked: address === tab.state?.address ? null : address.trim() });
      const refused = await link.go(tab.page, address);
      change(id, { refused, ...(refused !== null && { asked: null }) });
      return refused === null;
    },
    step(id, step) {
      const page = tabOf(id)?.page ?? null;
      change(id, { refused: null, asked: null });
      if (page !== null) link.step(page, step);
    },
    nothingCame(id) {
      change(id, { asked: null });
    },
    focus(id) {
      const page = tabOf(id)?.page ?? null;
      if (page !== null && of(placeOf(id) ?? '').shown === id) link.focus(page);
    },
  };
}
