import { isTauri } from '@tauri-apps/api/core';

import type { PageState } from '@/shared/contract/web-pages';
import type { OpenedPage } from '@/shared/contract/web-tab';
import { openStream } from '@/shared/lib/atlas-client/open-stream';
import { hostPlatformFrom } from '@/shared/lib/desktop-shell/host-platform';
import { parseNativeError } from '@/shared/lib/desktop-shell/native-error';
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

import type { NotOpened, WebTabLink } from './web-tab-link';

/** Whether a page can stand in Atlas; elsewhere the person's own browser opens it (`web_tab/own_browser.rs`). */
export const pagesStandInAtlas = (): boolean => hostPlatformFrom(navigator.userAgent) === 'macos';

const whyNot = (error: unknown): NotOpened => (parseNativeError(error).code === 'web-tab-not-an-address' ? 'not-an-address' : 'not-opened');

// eslint-disable-next-line no-restricted-syntax -- only a page that went meanwhile refuses, and it has nothing left to do
const tell = (command: string, given: Record<string, unknown>) => void nativeInvoke()?.(command, given).catch(() => undefined);

/** Calls the commands of `src-tauri/src/app_shell/web_tab.rs`. No address is logged on either side. */
export const webTabLink: WebTabLink = {
  async open(address, place) {
    const invoke = nativeInvoke();
    if (!invoke) return 'not-opened';
    try {
      return (await invoke<OpenedPage>('web_tab_open', { address, place })).page;
    } catch (error) {
      return whyNot(error);
    }
  },
  listen(hears) {
    if (!isTauri()) return;
    let pages = new Map<number, PageState>();
    openStream('web_pages', {}, {
      onSnapshot: (snapshot) => {
        pages = new Map(snapshot.pages.map(({ page, state }) => [page, state]));
        hears(pages);
      },
      onItem: (item) => {
        pages = new Map(pages);
        if (item.kind === 'closed') pages.delete(item.page);
        else pages.set(item.standing.page, item.standing.state);
        hears(pages);
      },
      // It ends with the app alone: the list lives as long as Rust does.
      onFailed: () => undefined,
    });
  },
  async go(page, address) {
    try {
      await nativeInvoke()?.('web_tab_go', { page, address });
      return null;
    } catch (error) {
      return whyNot(error);
    }
  },
  step: (page, step) => tell('web_tab_step', { page, step }),
  place: (page, place) => tell('web_tab_place', { page, place }),
  focus: (page) => tell('web_tab_focus', { page }),
  async picture(page) {
    try {
      const drawn = await nativeInvoke()?.<ArrayBuffer>('web_tab_picture', { page });
      return drawn ? new Blob([drawn], { type: 'image/jpeg' }) : null;
    } catch {
      return null;
    }
  },
  close: (page) => tell('web_tab_close', { page }),
  openInOwnBrowser: (url) => tell('open_external_url', { url }),
};
