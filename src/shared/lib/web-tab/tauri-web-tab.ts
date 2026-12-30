import { Channel } from '@tauri-apps/api/core';

import type { OpenedPage, PageState } from '@/shared/contract/web-tab';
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
  async open(address, place, onChange) {
    const invoke = nativeInvoke();
    if (!invoke) return 'not-opened';
    try {
      return (await invoke<OpenedPage>('web_tab_open', { address, place, changed: new Channel<PageState>(onChange) })).page;
    } catch (error) {
      return whyNot(error);
    }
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
